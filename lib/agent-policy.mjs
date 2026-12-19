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
