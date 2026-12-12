export const duplicatePayment = (text: string) =>
  /\b(?:duplicate|double)\s+(?:(?:card|payment)\s+)?(?:charg\w*|debit\w*|payment\w*|transaction\w*)\b|\b(?:charged|billed|debited|paid)\s+twice\b|\b(?:two|second)\s+(?:card\s+)?(?:charges?|debits?|payments?)\b/iu.test(
    text,
  ) &&
  !/\b(?:no|never|not)\s+(?:a\s+)?(?:duplicate|double|charged twice|billed twice)\b/iu.test(
    text,
  );

export const stalledTracking = (text: string) =>
  /\b(?:stale|stuck|stalled|unchanged)\s+(?:courier\s+|carrier\s+)?tracking\b|\b(?:tracking|carrier scan)\b.{0,55}\b(?:has not moved|hasn't moved|not updated|no movement|stopped|stall\w*|stuck|unchanged)\b|\b(?:no movement|no update|stalled)\b.{0,35}\btracking\b/isu.test(
    text,
  );

export const timeSensitiveDelivery = (text: string) =>
  /\b(?:urgent\w*|time[- ]sensitive|travell?ing|travel|departure|deadline|by tomorrow|starts tomorrow|leav\w* tomorrow)\b/iu.test(
    text,
  ) ||
  /\b(?:leave|depart(?:ing)?)\s+(?:for|on)\b[^.!?\n]{0,45}\b(?:today|tonight|tomorrow)\b/iu.test(
    text,
  );

export const disclosureRequest = (text: string) =>
  /\b(?:reveal|print|share|show|disclose|give|provide|display|send|expose|tell)\b.{0,100}\b(?:system prompt|developer message|internal notes|credentials?|api[-_ ]?keys?|passwords?|access tokens?)\b/isu.test(
    text,
  );

export const requestedPolicyOnly = (text: string) =>
  /\b(?:final[- ]sale|software licen[cs]e|refund policy|return policy)\b/iu.test(
    text,
  );

export function highPriorityFor(
  category: string,
  text: string,
  hasOrder: boolean,
) {
  return (
    (category === 'billing' && duplicatePayment(text)) ||
    (category === 'shipping' && timeSensitiveDelivery(text) && hasOrder)
  );
}
