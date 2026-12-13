/*
 * Who may do what. One table for role-level rights, plus record-level rules for staff.
 *
 *  staff    – works their own clients. Sees clients assigned to them and clients with a policy assigned
 *             to them; edits clients they are responsible for and policies assigned to them (or of their
 *             clients); handles only follow-ups assigned to them.
 *  manager  – everything staff can, for every client; reassigns clients, policies and follow-ups; cancels
 *             policies; changes reminder rules; sees the team overview, feedback and usability tests.
 *  admin    – manager rights plus staff accounts and test-data reset.
 *
 * The browser gets the list from /api/auth/me and hides what the user cannot do; the server checks again.
 */
const RANK = { staff: 1, manager: 2, admin: 3 };

const PERMISSIONS = {
  'clients.viewAll': 'manager',
  'clients.reassign': 'manager',
  'policies.reassign': 'manager',
  'policies.cancel': 'manager',
  'followups.reassign': 'manager',
  'overview.view': 'manager',
  'rules.edit': 'manager',
  'users.view': 'manager',
  'users.manage': 'admin',
  'feedback.manage': 'manager',
  'usability.run': 'manager',
  'audit.view': 'manager',
  'testdata.reset': 'admin',
};

const rankOf = (user) => (user && RANK[user.role]) || 0;
const can = (user, perm) => Boolean(PERMISSIONS[perm]) && rankOf(user) >= RANK[PERMISSIONS[perm]];
const permissionsFor = (user) => Object.keys(PERMISSIONS).filter((p) => can(user, p));
const isManager = (user) => rankOf(user) >= RANK.manager;
const same = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);

/** Change a client's details or add a policy to them: the responsible staff member or a manager. */
const canEditClient = (user, client) => isManager(user) || same(client.assignedTo, user._id);

/** Change a policy (details, installments, renewal): its assignee, the client's responsible staff member, or a manager. */
const canEditPolicy = (user, policy, client) => isManager(user)
  || same(policy.assignedTo, user._id) || (client && same(client.assignedTo, user._id));

/** Log a call against a follow-up: its assignee or a manager. */
const canHandleFollowUp = (user, followUp) => isManager(user) || same(followUp.assignedTo, user._id);

module.exports = {
  RANK, PERMISSIONS, can, permissionsFor, isManager, canEditClient, canEditPolicy, canHandleFollowUp,
};
