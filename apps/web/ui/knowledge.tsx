'use client';

import { useEffect, useRef, useState } from 'react';
import { PolicyText } from './policy-text';
import { useResource } from '../lib/api';
import type { Policy, SearchHit } from '../lib/contracts';
import {
  Badge,
  Card,
  Empty,
  Facts,
  Feedback,
  Icon,
  Loading,
  PageHead,
  dateTime,
  segment,
} from './core';

export function PolicyButton({
  id,
  title,
  passages = [],
}: {
  id: string;
  title: string;
  passages?: string[];
}) {
  const [opened, setOpened] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const resource = useResource<{ document: Policy }>(
    opened ? '/api/v1/documents/' + segment(id) : null,
  );
  const policy = resource.data?.document;
  useEffect(() => {
    if (opened && !dialog.current?.open) dialog.current?.showModal();
  }, [opened]);
  return (
    <>
      <button
        type="button"
        className="citation"
        ref={trigger}
        onClick={() => setOpened(true)}
      >
        <Icon name="book" size={17} />
        <span>
          {title}
          {title !== id && <small>{id}</small>}
        </span>
        <Icon name="arrow" size={16} />
      </button>
      {opened && (
        <dialog
          className="policy-dialog"
          aria-label="Policy reference"
          ref={dialog}
          onClose={() => {
            setOpened(false);
            trigger.current?.focus();
          }}
        >
          <div className="dialog-heading">
            <h2>{policy?.title ?? 'Policy reference'}</h2>
            <button
              autoFocus
              className="button icon-button"
              aria-label="Close policy reference"
              onClick={() => dialog.current?.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          {resource.pending && <Loading label="Loading policy…" />}
          <Feedback error={resource.error} retry={resource.reload} />
          {policy && (
            <>
              <Facts
                values={[
                  { label: 'Document ID', value: <code>{policy.doc_id}</code> },
                  {
                    label: 'Trust',
                    value: <Badge value={policy.trust_status} />,
                  },
                  { label: 'Source revision', value: policy.version },
                  { label: 'Audience', value: policy.audience },
                  {
                    label: 'Repository record updated',
                    value: dateTime(policy.updated_at),
                  },
                ]}
              />
              <p className="hint policy-metadata">
                The source revision comes from the policy. The repository
                timestamp reflects when the local record was imported or
                updated.
              </p>
              {policy.trust_status === 'policy' && policy.content ? (
                <PolicyText
                  content={policy.content}
                  title={policy.title}
                  passages={passages}
                />
              ) : (
                <p className="hint">
                  This document is unavailable as customer-facing policy
                  evidence.
                </p>
              )}
            </>
          )}
        </dialog>
      )}
    </>
  );
}

export function Knowledge() {
  const [query, setQuery] = useState('');
  const search = useResource<{ results: SearchHit[] }>(
    query
      ? '/api/v1/documents/search?' +
          new URLSearchParams({ q: query, limit: '12' })
      : null,
  );
  return (
    <>
      <PageHead
        title="Knowledge base"
        description="Find trusted policy documents used to ground support replies. Full-text relevance scores rank matches and do not measure confidence."
      />
      <section className="card filter-card" aria-label="Policy search">
        <form
          className="filters"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(String(new FormData(event.currentTarget).get('q')).trim());
          }}
        >
          <label className="search-label">
            Search policies
            <span className="input-icon">
              <Icon name="search" size={17} />
              <input
                name="q"
                maxLength={256}
                placeholder="e.g. damaged item replacement"
                type="search"
                required
              />
            </span>
          </label>
          <button type="submit" className="button primary">
            Search
          </button>
          <button type="reset" className="button" onClick={() => setQuery('')}>
            Clear
          </button>
        </form>
      </section>
      <Card
        title="Policy results"
        icon="book"
        aside={
          search.data && (
            <span className="muted">
              {search.data.results.length}{' '}
              {search.data.results.length === 1 ? 'match' : 'matches'}
            </span>
          )
        }
      >
        <Feedback error={search.error} retry={search.reload} />
        {search.pending && <Loading label="Searching policies…" />}
        {search.data ? (
          search.data.results.length ? (
            <ul className="knowledge-results">
              {search.data.results.map((hit) => (
                <li key={hit.doc_id}>
                  <PolicyButton id={hit.doc_id} title={hit.title} />
                  <p>
                    {hit.snippet
                      .split(/(\[\[[^\]]+\]\])/g)
                      .map((part, index) =>
                        index % 2 === 0 ? (
                          part
                        ) : (
                          <mark key={index}>{part.slice(2, -2)}</mark>
                        ),
                      )}
                  </p>
                  <span className="row-note">
                    Relevance {hit.score.toFixed(3)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              title="No matching policies"
              detail="Try a product, issue or policy term."
            />
          )
        ) : (
          !query && (
            <Empty
              title="Search for a policy"
              detail="Use terms that describe the customer’s issue."
            />
          )
        )}
      </Card>
    </>
  );
}
