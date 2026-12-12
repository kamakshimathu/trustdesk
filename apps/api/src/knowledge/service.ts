import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import {
  isOfficialDocument,
  OFFICIAL_SOURCE_PREFIX,
  PACK_WRITE_LOCK,
} from './trust.js';

export interface DocumentInput {
  id: string;
  title: string;
  content: string;
  sourcePath: string;
  version: string;
  audience: string;
}

interface SearchHit {
  doc_id: string;
  title: string;
  snippet: string;
  score: number;
}

export class DocumentConflict extends Error {}

export function getDocument(database: PrismaClient, id: string) {
  return database.knowledgeDocument.findUnique({ where: { id } });
}

export async function ingestDocuments(
  database: PrismaClient,
  documents: DocumentInput[],
  actorId: string,
) {
  try {
    return await database.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PACK_WRITE_LOCK}::bigint)`;
      const existing = await tx.knowledgeDocument.findMany({
        where: {
          OR: [
            { id: { in: documents.map(({ id }) => id) } },
            {
              sourcePath: { in: documents.map(({ sourcePath }) => sourcePath) },
            },
          ],
        },
      });
      const byId = new Map(existing.map((document) => [document.id, document]));
      const bySource = new Map(
        existing.map((document) => [document.sourcePath, document]),
      );
      const inserts = [];

      for (const document of documents) {
        const previous = byId.get(document.id);
        if (previous) {
          const fields = [
            'title',
            'content',
            'sourcePath',
            'version',
            'audience',
          ] as const;
          if (fields.some((key) => previous[key] !== document[key]))
            throw new DocumentConflict();
          continue;
        }
        if (
          bySource.has(document.sourcePath) ||
          isOfficialDocument(document.id) ||
          document.sourcePath.startsWith(OFFICIAL_SOURCE_PREFIX)
        )
          throw new DocumentConflict();
        inserts.push({
          ...document,
          trustStatus: 'quarantined' as const,
          trustReason: 'uploaded_unreviewed',
          ingestedBy: actorId,
        });
      }

      if (inserts.length > 0)
        await tx.knowledgeDocument.createMany({ data: inserts });
      return {
        ingested: inserts.length,
        unchanged: documents.length - inserts.length,
        document_ids: documents.map(({ id }) => id),
      };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new DocumentConflict();
    }
    throw error;
  }
}

export interface SearchDocument {
  id: string;
  title: string;
  content: string;
  trustStatus: string;
  sourcePath: string;
}

function searchExact(
  database: PrismaClient,
  query: string,
  limit: number,
  corpus?: SearchDocument[],
) {
  // The weighted expression and eligibility predicate match the partial GIN index.
  const source = corpus
    ? Prisma.sql`jsonb_to_recordset(${JSON.stringify(corpus)}::jsonb) AS doc("id" text, "title" text, "content" text, "trustStatus" text)`
    : Prisma.sql`"KnowledgeDocument" AS doc`;
  return database.$queryRaw<SearchHit[]>`
    WITH search AS (SELECT plainto_tsquery('english', ${query}) AS terms),
    ranked AS (
      SELECT doc."id", doc."title", doc."content", search.terms,
        ts_rank(
          setweight(to_tsvector('english', doc."title"), 'A') ||
          setweight(to_tsvector('english', doc."content"), 'B'),
          search.terms, 32
        )::double precision AS score
      FROM ${source} CROSS JOIN search
      WHERE doc."trustStatus" = 'policy' AND numnode(search.terms) > 0
        AND (
          setweight(to_tsvector('english', doc."title"), 'A') ||
          setweight(to_tsvector('english', doc."content"), 'B')
        ) @@ search.terms
      ORDER BY score DESC, doc."id" ASC
      LIMIT ${limit}
    )
    SELECT "id" AS doc_id, "title",
      ts_headline('english', regexp_replace("content", '(^|[\r\n])[ \t]*(#+|[-*+])[ \t]+', ' ', 'g'), terms,
        'MaxWords=46, MinWords=12, MaxFragments=1, StartSel=[[, StopSel=]]') AS snippet,
      score
    FROM ranked
    ORDER BY score DESC, "id" ASC
  `;
}

function readableExcerpt(snippet: string) {
  const text = snippet.replace(/\s+/g, ' ').trim();
  if (text.length <= 360 && /[.!?][”"']?$/.test(text)) return text;
  // Prefer a complete sentence when that boundary retains the highlighted terms.
  const sentences = [...text.slice(0, 360).matchAll(/[.!?](?=\s|$)/g)];
  const lastMatch = text.lastIndexOf(']]');
  const boundary = sentences.at(-1)?.index;
  if (boundary !== undefined && boundary > lastMatch && boundary >= 50)
    return (
      text.slice(0, boundary + 1) + (boundary + 1 < text.length ? ' …' : '')
    );
  const shortened =
    text.length > 360
      ? text
          .slice(0, 358)
          .replace(/\s+\S*$/, '')
          .replace(/\[\[(?!.*\]\]).*$/, '')
          .trimEnd()
      : text;
  return shortened + ' …';
}

export async function searchPolicy(
  database: PrismaClient,
  query: string,
  limit: number,
  corpus?: SearchDocument[],
) {
  const primary = await searchExact(database, query, limit, corpus);
  const expanded = query
    .replace(
      /\b(?:delayed|late|stalled|stuck)\s+(?:shipment|shipping|parcel|package|delivery|tracking)\b/gi,
      'stale tracking',
    )
    .replace(/\b(?:arrived broken|broken on arrival)\b/gi, 'damaged')
    .replace(
      /\b(?:billed twice|charged twice|double charge)\b/gi,
      'duplicate charge',
    );
  const results =
    primary.length || expanded === query
      ? primary
      : await searchExact(database, expanded, limit, corpus);
  const best = results[0]?.score ?? 0;
  return results
    .filter(({ score }) => score >= Math.max(0.001, best * 0.01))
    .map((result) => ({ ...result, snippet: readableExcerpt(result.snippet) }));
}
