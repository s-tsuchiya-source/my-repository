require('dotenv').config();

const { App } = require('@slack/bolt');
const { google } = require('googleapis');
const fs = require('fs');
const dayjs = require('dayjs');
require('dayjs/locale/ja');
dayjs.locale('ja');

// ---------- Google Calendar の準備（GoogleAuth版） ----------

const KEYFILE = 'nippou_service-account.json';

// service-account.json を読み込み
const raw = fs.readFileSync(KEYFILE, 'utf8');
const credentials = JSON.parse(raw);

// Windows環境だと \n が埋め込まれていることがあるので念のため置換
if (credentials.private_key) {
  credentials.private_key = credentials.private_key.replace(/\\n/g, '\n');
}

// GoogleAuth を使ってクライアントを作成
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
});

// 指定日のイベントを取得
async function getEventsForDate(date) {
  // 認証クライアントを取得
  const authClient = await auth.getClient();

  // 認証つきの Calendar クライアントを生成
  const calendar = google.calendar({ version: 'v3', auth: authClient });

  const timeMin = dayjs(date).startOf('day').toISOString();
  const timeMax = dayjs(date).endOf('day').toISOString();

  const res = await calendar.events.list({
    calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: 'startTime',
  });

  return res.data.items || [];
}

// ---------- 日報フォーマット整形 ----------

function formatNippou(todayEvents, tomorrowEvents, userName) {
  const todayStr = dayjs().format('YYYY/MM/DD');

  let text = `【日報】${todayStr} - ${userName}\n`;
  text += '■ 本日の業務\n';

  if (todayEvents.length === 0) {
    text += '（本日の予定はありません）\n';
  } else {
    todayEvents.forEach(ev => {
      const start = ev.start.dateTime || ev.start.date; // 終日対応
      const end = ev.end.dateTime || ev.end.date;

      const startStr = dayjs(start).format('HH:mm');
      const endStr = dayjs(end).format('HH:mm');

      text += `${startStr}~${endStr} ${ev.summary}\n`;
    });
  }

  text += '\n\n■ 明日の予定\n';

  if (tomorrowEvents.length === 0) {
    text += '（明日の予定はありません）\n';
  } else {
    tomorrowEvents.forEach((ev, i) => {
      text += `${i + 1}：${ev.summary}\n`;
    });
  }

  text += '\n\n■ 感謝\n\n\n■ 相談事項\n\n';

  return text;
}

// ---------- Slack Bolt アプリ ----------

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  signingSecret: process.env.SLACK_SIGNING_SECRET,
});

// /nippou コマンド
app.command('/gcale', async ({ ack, body, respond }) => {
  // Slack へ即時レスポンス（受付完了）
  await ack();

  try {
    const userName = process.env.USER_NAME || body.user_name || 'ユーザー';

    const today = dayjs();
    const tomorrow = dayjs().add(1, 'day');

    const [todayEvents, tomorrowEvents] = await Promise.all([
      getEventsForDate(today),
      getEventsForDate(tomorrow),
    ]);

    const text = formatNippou(todayEvents, tomorrowEvents, userName);

    await respond({
      text,
      response_type: 'ephemeral', // コマンド実行者だけに表示
    });
  } catch (err) {
    console.error(err);
    await respond('日報の作成中にエラーが発生しました…。');
  }
});

// アプリ起動
(async () => {
  const port = process.env.PORT || 3000;
  await app.start(port);
  console.log(`⚡️ nippou-bot is running on port ${port}`);
})();
