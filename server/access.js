/*
 * Record-level access. Role rights and the staff/manager rules are described in permissions.js.
 */
const mongoose = require('mongoose');
const { Client, Policy } = require('./models');
const { isManager, canEditClient, canEditPolicy } = require('./permissions');
const { HttpError } = require('./util');

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const isId = (id) => mongoose.Types.ObjectId.isValid(String(id)) && String(oid(id)) === String(id);

/** Which staff member's work to show: staff always themselves; managers everyone, or ?staff=<id>. */
function staffScope(req) {
  if (!isManager(req.user)) return req.user._id;
  const s = req.query.staff;
  return s && isId(s) ? oid(s) : null;
}

/** Mongo filter on Client matching what this user may see. */
async function clientFilter(req) {
  const staff = staffScope(req);
  if (!staff) return {};
  const viaPolicy = await Policy.distinct('client', { assignedTo: staff });
  return { $or: [{ assignedTo: staff }, { _id: { $in: viaPolicy } }] };
}

/**
 * Load a client the user may see. With { edit: true } the user must also be allowed to change it
 * (staff who only look after one of the client's policies can view the client and log calls, not edit).
 */
async function loadClientFor(req, id, { edit = false } = {}) {
  if (!isId(id)) throw new HttpError(404, 'Client not found');
  const client = await Client.findById(id);
  if (!client) throw new HttpError(404, 'Client not found');
  if (!isManager(req.user) && String(client.assignedTo) !== String(req.user._id)) {
    const viaPolicy = await Policy.exists({ client: client._id, assignedTo: req.user._id });
    if (!viaPolicy) throw new HttpError(403, 'This client is assigned to another staff member');
  }
  if (edit && !canEditClient(req.user, client)) {
    throw new HttpError(403, 'Only the responsible staff member or a manager can change this client');
  }
  return client;
}

/** Load a policy the user may see; { edit: true } also requires the right to change it. */
async function loadPolicyFor(req, id, { edit = false } = {}) {
  if (!isId(id)) throw new HttpError(404, 'Policy not found');
  const policy = await Policy.findById(id);
  if (!policy) throw new HttpError(404, 'Policy not found');
  const client = await loadClientFor(req, policy.client);
  if (edit && !canEditPolicy(req.user, policy, client)) {
    throw new HttpError(403, 'Only the responsible staff member or a manager can change this policy');
  }
  return policy;
}

module.exports = { oid, isId, staffScope, clientFilter, loadClientFor, loadPolicyFor };
