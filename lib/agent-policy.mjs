export function qualifyLead(lead, requiredFields) {
  if (!lead || typeof lead !== "object" || Array.isArray(lead)) return null;
  const hasValue = (field) => typeof lead[field] === "string" && lead[field].trim().length > 0;
  return { ...lead, should_save: requiredFields.every(hasValue) && (hasValue("email") || hasValue("phone")) };
}

export function clientPolicy(config) {
  const safe = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  return {
    enabled: safe.lead_capture_enabled === true,
    required: Array.isArray(safe.required_lead_fields)
      ? safe.required_lead_fields.filter((field) => ["name", "company", "email", "phone"].includes(field))
      : ["name"],
  };
}

const pricing = /[$€£¥₹]|\b(?:pric(?:e|es|ing)|costs?|charg(?:e|es|ing)|fees?|rates?|quotes?|discounts?|deals?|budget|afford|expensive|cheap|payment|pay(?:ing)?|dollars?|cents?|euros?|pounds?|bucks?|free|complimentary|how much|how many|grand|hundred|thousand|million)\b/i;
const number = /\d|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/i;
export const PRICING_REFERRAL = "Please contact the business directly for pricing information.";
export const mentionsPricing = (text) => pricing.test(text);
export const safePricingReply = (text) => pricing.test(text) || number.test(text) ? "Please contact the business directly for the most accurate details." : text;
