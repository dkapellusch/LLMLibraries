const { nowIso, dateIsoFrom } = require('./helpers');

const LOAN_DAYS = 21;

function dueFromNow() {
  return dateIsoFrom(new Date(Date.now() + LOAN_DAYS * 86400000));
}

function getLoan(db, loanId) {
  return db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
}

function activeOrQueuedFor(db, memberId, bookId) {
  return db.prepare(`SELECT * FROM loans WHERE book_id = ? AND member_id = ? AND status IN ('queued', 'active')`).get(bookId, memberId);
}

function queuePosition(db, loan) {
  const n = db.prepare(`SELECT COUNT(*) n FROM loans WHERE book_id = ? AND status = 'queued'
    AND (reserved_at < ? OR (reserved_at = ? AND id < ?))`).get(loan.book_id, loan.reserved_at, loan.reserved_at, loan.id).n;
  return n + 1;
}

function reserve(db, member, bookId) {
  const existing = activeOrQueuedFor(db, member.id, bookId);
  if (existing) return { kind: 'exists', loan: existing };

  const copy = db.prepare(`SELECT * FROM copies WHERE book_id = ? AND status = 'available' ORDER BY id LIMIT 1`).get(bookId);
  if (copy) {
    const info = db.prepare(`INSERT INTO loans (book_id, copy_id, member_id, status, due_at)
                             VALUES (?, ?, ?, 'active', ?)`).run(bookId, copy.id, member.id, dueFromNow());
    db.prepare(`UPDATE copies SET status = 'loaned' WHERE id = ?`).run(copy.id);
    return { kind: 'active', loan: getLoan(db, info.lastInsertRowid) };
  }
  const info = db.prepare(`INSERT INTO loans (book_id, member_id, status) VALUES (?, ?, 'queued')`).run(bookId, member.id);
  return { kind: 'queued', loan: getLoan(db, info.lastInsertRowid) };
}

function promoteOnReturn(db, copyId, bookId) {
  const queued = db.prepare(`SELECT * FROM loans WHERE book_id = ? AND status = 'queued'
                            ORDER BY reserved_at ASC, id ASC LIMIT 1`).get(bookId);
  if (!queued) return null;
  db.prepare(`UPDATE copies SET status = 'loaned' WHERE id = ?`).run(copyId);
  db.prepare(`UPDATE loans SET copy_id = ?, status = 'active', due_at = ? WHERE id = ?`).run(copyId, dueFromNow(), queued.id);
  return getLoan(db, queued.id);
}

function returnLoan(db, member, loanId) {
  const loan = getLoan(db, loanId);
  if (!loan) return { kind: 'notfound' };
  if (loan.member_id !== member.id) return { kind: 'forbidden' };
  if (loan.status !== 'active') return { kind: 'invalid' };

  db.prepare(`UPDATE loans SET status = 'returned', returned_at = ? WHERE id = ?`).run(nowIso(), loan.id);
  db.prepare(`UPDATE copies SET status = 'available' WHERE id = ?`).run(loan.copy_id);
  // Promote the next queued request.
  const promoted = promoteOnReturn(db, loan.copy_id, loan.book_id);
  return { kind: 'returned', loan: getLoan(db, loan.id), promoted };
}

function cancelLoan(db, member, loanId) {
  const loan = getLoan(db, loanId);
  if (!loan) return { kind: 'notfound' };
  if (loan.member_id !== member.id) return { kind: 'forbidden' };
  if (loan.status === 'queued') {
    db.prepare(`UPDATE loans SET status = 'cancelled' WHERE id = ?`).run(loan.id);
    return { kind: 'cancelled', loan: getLoan(db, loan.id) };
  }
  if (loan.status === 'active') {
    return returnLoan(db, member, loanId);
  }
  return { kind: 'invalid' };
}

function renewLoan(db, member, loanId) {
  const loan = getLoan(db, loanId);
  if (!loan) return { kind: 'notfound' };
  if (loan.member_id !== member.id) return { kind: 'forbidden' };
  if (loan.status !== 'active') return { kind: 'invalid' };
  if (loan.renewals >= 2) return { kind: 'limit' };
  const queued = db.prepare(`SELECT COUNT(*) n FROM loans WHERE book_id = ? AND status = 'queued'`).get(loan.book_id).n;
  if (queued > 0) return { kind: 'queuewait' };
  const due = new Date(String(loan.due_at).replace(' ', 'T') + 'Z');
  if (Number.isNaN(due.getTime())) return { kind: 'invalid' };
  if (due.getTime() < Date.now()) return { kind: 'overdue' };
  const newDue = dateIsoFrom(new Date(due.getTime() + LOAN_DAYS * 86400000));
  db.prepare(`UPDATE loans SET due_at = ?, renewals = renewals + 1 WHERE id = ?`).run(newDue, loan.id);
  return { kind: 'renewed', loan: getLoan(db, loan.id) };
}

module.exports = {
  LOAN_DAYS, reserve, returnLoan, cancelLoan, renewLoan, getLoan, activeOrQueuedFor, queuePosition,
};
