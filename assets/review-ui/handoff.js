// The browser only displays receipts. The server constructs and sends the command.
function canSend(status) {
  return !status || status === "offline" || status === "failed";
}
function relayMessage(status, result) {
  switch (status) {
    case "queued": return "已发送到原对话。" + result;
    case "waiting": return "已加入原对话队列，等待唤醒。" + result;
    case "sending": return "正在发送到原对话…";
    case "offline": return "暂未连接到原对话。请检查工作台连接后重试。";
    case "failed": return "发送失败，请重试。已保存的内容不会丢失。";
    case "unknown": return "发送结果暂未确认，请查看原对话队列，避免重复发送。";
    default: return "已保存，尚未发送到原对话。";
  }
}
