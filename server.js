const TelegramBot = require("node-telegram-bot-api");
const express = require("express");
const cors = require("cors");
const fs = require("fs");

// ===================== CONFIG =====================
const token = "8056341772:AAFCdAO_GKP3uIKmwMZ1rcd9rgQ1KOuN-Os"; // <-- paste your BotFather token here (keep secret)
const BOT_USERNAME = "cashx_app_bot"; // @ නැතුව
const PORT = process.env.PORT || 3000;

// IMPORTANT:
// - First you can keep WEBAPP_URL as your Netlify URL
// - Later when backend is hosted (Render), set API_BASE_URL to that hosted URL
const WEBAPP_URL = "https://YOUR_NETLIFY_SITE.netlify.app"; // <-- change this
const API_BASE_URL = process.env.API_BASE_URL || `http://localhost:${PORT}`;

// Bonuses (ඔයා කලින් කියපු pattern එකට)
const NEW_USER_BONUS = 100; // new user gets
const REF_OWNER_BONUS = 200; // referrer gets

// Earn amount (demo)
const DEFAULT_EARN_AMOUNT = 50;

// DB file
const DB_FILE = "./users.json";

// ===================== BOT =====================
const bot = new TelegramBot(token, { polling: true });

// ===================== EXPRESS =====================
const app = express();
app.use(cors());
app.use(express.json());

// ===================== DB HELPERS =====================
function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ users: {}, withdraws: [] }, null, 2));
  }
  const raw = fs.readFileSync(DB_FILE, "utf8");
  return JSON.parse(raw);
}

function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function ensureUser(db, userId, profile = null) {
  if (!db.users[userId]) {
    db.users[userId] = {
      balance: 0,
      referrals: 0,
      referredBy: null,
      createdAt: new Date().toISOString(),
      profile: profile
        ? {
            id: profile.id,
            first_name: profile.first_name || "",
            last_name: profile.last_name || "",
            username: profile.username || ""
          }
        : null
    };
  }
}

function referralLink(userId) {
  return `https://t.me/${BOT_USERNAME}?start=${userId}`;
}

// ===================== BOT COMMANDS =====================

// /start [ref]
bot.onText(/\/start(.*)/, (msg, match) => {
  const userId = String(msg.from.id);
  const ref = (match[1] || "").trim(); // referrer userId (as text)
  const db = loadDB();

  ensureUser(db, userId, msg.from);

  // Apply referral only once, and cannot refer self
  if (ref && ref !== userId && db.users[ref] && !db.users[userId].referredBy) {
    db.users[userId].balance += NEW_USER_BONUS;
    db.users[userId].referredBy = ref;

    db.users[ref].balance += REF_OWNER_BONUS;
    db.users[ref].referrals += 1;
  }

  saveDB(db);

  const text =
    `👋 Welcome to Cash X!\n\n` +
    `💰 New user bonus: ${NEW_USER_BONUS}\n` +
    `🎁 Referrer bonus: ${REF_OWNER_BONUS}\n\n` +
    `🔗 Your referral link:\n${referralLink(userId)}\n\n` +
    `Open the app below 👇`;

  bot.sendMessage(userId, text, {
    reply_markup: {
      inline_keyboard: [[{ text: "🚀 Open Cash X App", web_app: { url: WEBAPP_URL } }]]
    }
  });
});

// /balance
bot.onText(/\/balance/, (msg) => {
  const userId = String(msg.from.id);
  const db = loadDB();
  ensureUser(db, userId, msg.from);
  saveDB(db);

  const u = db.users[userId];
  bot.sendMessage(userId, `💰 Balance: ${u.balance} coins\n👥 Referrals: ${u.referrals}`);
});

// /ref
bot.onText(/\/ref/, (msg) => {
  const userId = String(msg.from.id);
  bot.sendMessage(userId, `🔗 Your referral link:\n${referralLink(userId)}`);
});

// /withdraw
bot.onText(/\/withdraw/, (msg) => {
  const userId = String(msg.from.id);
  bot.sendMessage(
    userId,
    `💵 Withdraw request:\n\nPlease type like this:\n/withdraw_amount 1000\n\n(Example: /withdraw_amount 500)`
  );
});

// /withdraw_amount 500
bot.onText(/\/withdraw_amount\s+(\d+)/, (msg, match) => {
  const userId = String(msg.from.id);
  const amount = Number(match[1]);

  const db = loadDB();
  ensureUser(db, userId, msg.from);

  if (!Number.isFinite(amount) || amount <= 0) {
    return bot.sendMessage(userId, "❌ Invalid amount.");
  }

  const bal = db.users[userId].balance;
  if (bal < amount) {
    return bot.sendMessage(userId, `❌ Not enough balance.\nYour balance: ${bal}`);
  }

  // Save withdraw request (demo: not auto pay)
  db.users[userId].balance -= amount;
  db.withdraws = db.withdraws || [];
  db.withdraws.push({
    id: "wd_" + Date.now(),
    userId,
    amount,
    status: "pending",
    createdAt: new Date().toISOString()
  });

  saveDB(db);

  bot.sendMessage(userId, `✅ Withdraw requested: ${amount} coins\n🕒 Status: pending`);
});

// ===================== API (FOR WEBAPP) =====================

// health check
app.get("/", (req, res) => res.send("Cash X server is running ✅"));

// get user data
app.get("/me/:id", (req, res) => {
  const userId = String(req.params.id);
  const db = loadDB();
  ensureUser(db, userId);
  saveDB(db);
  res.json(db.users[userId]);
});

// earn coins
app.post("/earn", (req, res) => {
  const { userId, amount } = req.body;

  if (!userId) return res.status(400).json({ ok: false, error: "userId required" });

  const add = Number(amount || DEFAULT_EARN_AMOUNT);
  if (!Number.isFinite(add) || add <= 0) return res.status(400).json({ ok: false, error: "invalid amount" });

  const db = loadDB();
  ensureUser(db, String(userId));
  db.users[String(userId)].balance += add;
  saveDB(db);

  res.json({ ok: true, balance: db.users[String(userId)].balance });
});

// withdraw request from webapp (optional)
app.post("/withdraw", (req, res) => {
  const { userId, amount } = req.body;

  if (!userId) return res.status(400).json({ ok: false, error: "userId required" });

  const a = Number(amount);
  if (!Number.isFinite(a) || a <= 0) return res.status(400).json({ ok: false, error: "invalid amount" });

  const db = loadDB();
  ensureUser(db, String(userId));

  if (db.users[String(userId)].balance < a) {
    return res.status(400).json({ ok: false, error: "not enough balance" });
  }

  db.users[String(userId)].balance -= a;
  db.withdraws = db.withdraws || [];
  db.withdraws.push({
    id: "wd_" + Date.now(),
    userId: String(userId),
    amount: a,
    status: "pending",
    createdAt: new Date().toISOString()
  });

  saveDB(db);
  res.json({ ok: true, balance: db.users[String(userId)].balance });
});

// ===================== START =====================
app.listen(PORT, () => {
  console.log("Server running on port", PORT);
  console.log("API_BASE_URL:", API_BASE_URL);
});
