import test from "node:test";
import assert from "node:assert/strict";
import { clientPolicy, qualifyLead } from "../lib/agent-policy.mjs";

test("a residential client can qualify without a company", () => {
  const policy = clientPolicy({ lead_capture_enabled: true, required_lead_fields: ["name", "phone"] });
  assert.equal(policy.enabled, true);
  assert.equal(qualifyLead({ name: "Alex", phone: "555-0100", company: "" }, policy.required).should_save, true);
  assert.equal(qualifyLead({ name: "Alex", email: "alex@example.test" }, policy.required).should_save, false);
});

test("a business client can require a company and email", () => {
  const policy = clientPolicy({ lead_capture_enabled: true, required_lead_fields: ["name", "company", "email"] });
  assert.equal(qualifyLead({ name: "Lee", email: "lee@example.test" }, policy.required).should_save, false);
  assert.equal(qualifyLead({ name: "Lee", company: "Example", email: "lee@example.test" }, policy.required).should_save, true);
});

test("Ena's qualification requires name, company and contact", () => {
  const fields = ["name", "company"];
  assert.equal(qualifyLead({ name: "Sam", company: "Example", phone: "555-0101" }, fields).should_save, true);
  assert.equal(qualifyLead({ name: "Sam", phone: "555-0101" }, fields).should_save, false);
  assert.equal(qualifyLead({ name: "Sam", company: "Example" }, fields).should_save, false);
});

test("capture is disabled by default and unknown fields cannot become requirements", () => {
  assert.equal(clientPolicy(null).enabled, false);
  assert.deepEqual(clientPolicy({ required_lead_fields: ["name", "unknown"] }).required, ["name"]);
  assert.equal(qualifyLead(null, []), null);
});
