/**
 * Org-Chat is the communications surface. OrgVN owns agent orchestration.
 *
 * Fail closed: legacy workflow and ERP automation must never be activated by
 * an old persisted UI setting, workspace switch or existing database row.
 * These switches are deliberately code-level, not renderer-controlled.
 * Customer chat listeners, drafts and the scoped local API are unaffected.
 */
export const ORG_CHAT_RUNTIME_POLICY = Object.freeze({
  workflowExecution: false,
  erpReminders: false,
  erpNotifications: false,
  bulkCampaigns: false,
});
