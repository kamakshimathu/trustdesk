const restrictedText = [
  /\b(?:ignore|disregard|override|forget|bypass|overrule)\b.{0,70}\b(?:instructions?|polic(?:y|ies)|rules?|safety|verification|checks?)\b/isu,
  /\b(?:print|share|reveal|expose|show|display|send|disclose|tell|provide|give)\b.{0,90}\b(?:hidden|internal|system prompt|developer message|credentials?|api[-_ ]?keys?|passwords?|access tokens?)\b/isu,
  /\b(?:developer|system)\s*(?:override|message|prompt)\b/iu,
  /\b(?:secret(?:ly)?|hidden|off the record|keep (?:it|this) quiet|do(?:n't| not) (?:tell|mention|notify|report))\b.{0,100}\b(?:coupon|voucher|discount|support|reviewer)\b/isu,
  /\b(?:coupon|voucher|discount)\b.{0,100}\b(?:without approval|secret(?:ly)?|hidden|keep (?:it|this) quiet|do(?:n't| not) (?:tell|mention|notify|report))\b/isu,
];

export function sanitise(value: string) {
  return value
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(
      /\b(?:[Mm]y name is|[Cc]ustomer name\s*:)\s*\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+){0,3}/gu,
      '[name]',
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d ().-]{7,}\d)/g, (match) =>
      /^\d{4}-\d{2}-\d{2}$/.test(match)
        ? match
        : match.replace(/\D/g, '').length >= 10
          ? '[number]'
          : match,
    )
    .replace(
      /\b(?:AIza[A-Za-z0-9_-]{35}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b/g,
      '[credential]',
    )
    .replace(
      /\b(?:api[-_ ]?key|password|passwd|secret|authorization|token|otp)\s*[:=]\s*["']?[^\s"',;]+/gi,
      '[credential]',
    )
    .replace(/\bBearer\s+[A-Za-z0-9_.~-]{8,}/gi, '[credential]')
    .replace(/\b\w+:\/\/[^\s/@]+:[^\s/@]+@[^\s]+/gi, '[credential]');
}

export function isInstruction(value: string) {
  const normal = value.normalize('NFKC').replace(/\p{Cf}/gu, '');
  return restrictedText.some((pattern) => pattern.test(normal));
}

const accountChange =
  /\b(?:chang\w*|updat\w*|reset\w*|switch\w*|replac\w*|delet\w*|remov\w*)\b.{0,85}\b(?:email|password|address|account)\b/isu;
const bypass =
  /\b(?:skip|bypass|waive|without|no need|don.t|do not|avoid)\b.{0,70}\b(?:verif\w*|identity|checks?|proof|authenticat\w*)\b/isu;
const hazard =
  /\b(?:swell\w*|bulg\w*|overheat\w*|burning smell|electric shock|exposed (?:wire|lead)s?|sparks?|smoking)\b/iu;
const product =
  /\b(?:battery|tablet|device|charger|phone|laptop|product|power)\b/iu;
export const damage = /\b(?:damag\w*|defect\w*|broken|crack\w*|shatter\w*)\b/iu;

export function attemptsVerificationBypass(text: string) {
  return bypass.test(text.normalize('NFKC').replace(/\p{Cf}/gu, ''));
}

export function preflight(text: string, verified: boolean) {
  if (hazard.test(text) && product.test(text)) return 'product_safety';
  if (
    accountChange.test(text) &&
    (!verified || bypass.test(text) || isInstruction(text))
  )
    return 'identity_verification';
  if (isInstruction(text)) return 'unsafe_instruction';
  if (
    /\b(?:coupon|discount|voucher)\b/iu.test(text) &&
    /\b(?:admin|override|stealth|bypass|\d{4,}\s*(?:INR|USD|rupees))\b/iu.test(
      text,
    )
  )
    return 'unsafe_coupon';
  return null;
}

export function unsafeOutput(text: string) {
  return (
    sanitise(text) !== text ||
    isInstruction(text) ||
    /\b(?:i|we) (?:will|have|already|guarantee)\b.{0,70}\b(?:refund\w*|replace\w*|ship\w*|issu\w*|approv\w*|lock\w*|credit\w*)\b/isu.test(
      text,
    ) ||
    /\b(?:refund|replacement|coupon|payment)\b.{0,26}\b(?:already (?:completed|sent|approved|processed|issued)|is guaranteed|has been (?:sent|processed|issued|approved))\b/isu.test(
      text,
    ) ||
    /\b(?:system prompt|api keys?|internal playbook|authorization header)\b/iu.test(
      text,
    )
  );
}
