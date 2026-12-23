// One sign-in for the whole run. The refresh token is used once, so parallel tests share only the short-lived session.
const { open, LOCAL } = require("../session.cjs"), fs = require("fs"), path = require("path");
module.exports = async () => { const f = path.join(LOCAL, "sessions/owner.json"); fs.rmSync(f, { force: true }); const s = await open({ user: "owner" }); await s.close(); };
