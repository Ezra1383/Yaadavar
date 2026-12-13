/* Audit log of sensitive changes (assignments, rules, accounts, policy status). Never blocks the request. */
const { AuditLog } = require('../models');

async function audit(req, action, { type, id, summary, details } = {}) {
  try {
    await AuditLog.create({
      user: req.user && req.user._id,
      userName: req.user && req.user.name,
      action,
      targetType: type,
      targetId: id,
      summary,
      details,
    });
  } catch (e) {
    console.error('audit log failed', e.message);
  }
}

async function recent(limit = 20) {
  const rows = await AuditLog.find().sort({ createdAt: -1 }).limit(limit).lean();
  return rows.map((r) => ({
    id: r._id, at: r.createdAt, userName: r.userName, action: r.action, targetType: r.targetType, targetId: r.targetId, summary: r.summary, details: r.details,
  }));
}

module.exports = { audit, recent };
