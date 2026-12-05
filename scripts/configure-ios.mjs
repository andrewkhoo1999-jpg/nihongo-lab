import fs from 'node:fs';
import path from 'node:path';

const plistPath = path.resolve('ios', 'App', 'App', 'Info.plist');

if (!fs.existsSync(plistPath)) {
  console.error(`Info.plist not found at: ${plistPath}`);
  process.exit(1);
}

let plist = fs.readFileSync(plistPath, 'utf8');

function setPlistString(xml, key, value) {
  const regex = new RegExp(`(<key>${key}<\\/key>\\s*<string>)([^<]*)(<\\/string>)`);
  if (regex.test(xml)) {
    return xml.replace(regex, `$1${value}$3`);
  }
  return xml.replace(
    /<\/dict>\s*<\/plist>\s*$/,
    `\t<key>${key}</key>\n\t<string>${value}</string>\n</dict>\n</plist>\n`
  );
}

function ensurePlistKeyBlock(xml, key, blockXml) {
  if (xml.includes(`<key>${key}</key>`)) {
    return xml;
  }
  return xml.replace(
    /<\/dict>\s*<\/plist>\s*$/,
    `\t<key>${key}</key>\n${blockXml}\n</dict>\n</plist>\n`
  );
}

// iOS 主畫面顯示名稱
plist = setPlistString(plist, 'CFBundleDisplayName', '日本語 Lab');
plist = setPlistString(plist, 'CFBundleName', '日本語 Lab');

// 麥克風與語音辨識權限說明（iOS 必要，否則開啟麥克風會閃退）
plist = setPlistString(
  plist,
  'NSMicrophoneUsageDescription',
  '日本語 Lab 需要使用麥克風進行日文 AI 口說對話、跟讀錄音對照與即時反應練習。'
);
plist = setPlistString(
  plist,
  'NSSpeechRecognitionUsageDescription',
  '日本語 Lab 需要使用語音辨識將您的日文口說轉換為文字，提供情境互動與個人化回饋。'
);

// 允許連線本機區域網路伺服器（如家中 Windows / Tailscale 測試）
plist = setPlistString(
  plist,
  'NSLocalNetworkUsageDescription',
  '日本語 Lab 需要連線至您於區域網路自架的個人日文學習伺服器。'
);

plist = ensurePlistKeyBlock(
  plist,
  'NSAppTransportSecurity',
  [
    '\t<dict>',
    '\t\t<key>NSAllowsLocalNetworking</key>',
    '\t\t<true/>',
    '\t</dict>',
  ].join('\n')
);

// 聲明未使用非豁免加密
plist = ensurePlistKeyBlock(plist, 'ITSAppUsesNonExemptEncryption', '\t<false/>');

// 狀態列樣式交由 Capacitor StatusBar 控制
plist = ensurePlistKeyBlock(plist, 'UIViewControllerBasedStatusBarAppearance', '\t<true/>');

fs.writeFileSync(plistPath, plist, 'utf8');
console.log('Successfully configured ios/App/App/Info.plist for 日本語 Lab.');
