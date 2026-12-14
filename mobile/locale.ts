export type Locale = 'en' | 'zh-CN';

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'zh-CN';
}

export const languageNames = { en: 'English', 'zh-CN': '简体中文' };

export const copy = {
  en: {
    assessmentHint: 'Please share your full answer in one message, without outside help.',
    language: 'Language', languageBadge: 'EN', alu: 'Alu', subtitle: 'Learning by Teaching',
    greeting: "Hi, I'm Alu, an explorer from Arcturus. Thank you for being my teacher!\n\n"
      + 'Could you teach me what correlation and causation mean on Earth and how they differ?',
    sound: {
      musicOn: 'Sound settings, background music on',
      musicOff: 'Sound settings, background music off',
      title: 'Sound settings', music: 'Background music', volume: 'Music volume', done: 'Done',
      percent: (value: number) => `${value}%`,
    },
    reveal: 'Show the full introduction immediately', back: 'Back',
    conversation: 'Teaching conversation', retry: 'Retry', retryLabel: 'Retry last message',
    resume: 'Resume conversation', startNew: 'Start new conversation',
    teach: 'Teach me something...', teachMore: 'Teach me more...',
    microphone: 'Microphone', attachment: 'Attachment', waiting: 'Waiting for Alu', send: 'Send',
    voice: {
      start: 'Start recording', stop: 'Stop recording', continue: 'Continue recording', cancel: 'Cancel recording',
      starting: 'Preparing microphone…', transcribing: 'Transcribing…', review: 'Review before sending',
      limit: 'Recordings can be up to 60 seconds.',
      permission: 'Allow microphone access in your phone settings.',
      unavailable: 'Voice input is unavailable in this preview.',
      empty: 'No speech was returned. Try recording again.',
      format: 'The recording could not be read. Try again.',
      network: 'Could not reach the voice service. Check your connection and try again.',
      timeout: 'Transcription timed out. Try again.',
      failed: 'Could not transcribe the recording. Try again.',
      cancelled: 'Recording cancelled. Draft kept.',
      interrupted: 'Recording was interrupted.',
      busy: 'The voice service is busy. Try again shortly.',
      budget: 'The voice test time limit has been reached.',
      balance: 'The voice service account has insufficient balance.',
    },
    draftLimit: (limit: number) => `Shorten this message to ${limit.toLocaleString('en')} characters or fewer.`,
  },
  'zh-CN': {
    assessmentHint: '请独立思考，不借助外部帮助，一次完整地告诉我你的想法。',
    language: '语言', languageBadge: '中文', alu: '阿路', subtitle: '以教促学',
    greeting: '你好，我是阿路，来自大角星的探险家。谢谢你愿意当我的老师！\n\n'
      + '你能教我地球上所说的相关关系和因果关系是什么意思，以及它们有什么区别吗？',
    sound: {
      musicOn: '声音设置，背景音乐已开启',
      musicOff: '声音设置，背景音乐已关闭',
      title: '声音设置', music: '背景音乐', volume: '音乐音量', done: '完成',
      percent: (value: number) => `${value}%`,
    },
    reveal: '立即显示完整介绍', back: '返回',
    conversation: '教学对话', retry: '重试', retryLabel: '重试上一条消息',
    resume: '继续对话', startNew: '开始新对话',
    teach: '教我一点新知识吧……', teachMore: '再教我一点吧……',
    microphone: '麦克风', attachment: '附件', waiting: '正在等待阿路回复', send: '发送',
    voice: {
      start: '开始录音', stop: '结束录音', continue: '继续录音', cancel: '取消录音',
      starting: '正在准备麦克风…', transcribing: '正在转写…', review: '检查后再发送',
      limit: '录音最长 60 秒。',
      permission: '请在手机设置中允许麦克风权限。',
      unavailable: '当前预览无法使用语音输入。',
      empty: '没有转写出文字，请重新录音。',
      format: '无法读取这段录音，请重新录音。',
      network: '连不上语音服务，请检查网络后重试。',
      timeout: '等待转写超时，请重试。',
      failed: '录音转写失败，请重试。',
      cancelled: '录音已取消，草稿已保留。',
      interrupted: '录音已中断。',
      busy: '语音服务正忙，请稍后重试。',
      budget: '语音测试时长已用完。',
      balance: '语音服务账号余额不足。',
    },
    draftLimit: (limit: number) => `请把这条消息缩短到 ${limit.toLocaleString('zh-CN')} 个字符以内。`,
  },
};

export const replyErrors = {
  reply_failed: ['Alu could not reply. Please retry.', '阿路暂时无法回复，请重试。'],
  missing_backend: ['Backend address is missing. Set it in the Expo configuration.', '缺少后端地址，请检查 Expo 配置。'],
  invalid_reply: ['The backend returned an invalid reply. Check the Mac backend, then retry.', '回复格式有误，请检查 Mac 上的服务后重试。'],
  busy: ['The backend is busy. Wait a moment, then retry.', '服务正忙，请稍后重试。'],
  backend_error: ['The backend returned an error. Check the Mac backend, then retry.', '服务遇到错误，请检查 Mac 上的服务后重试。'],
  timeout: ['The backend took too long. Check the connection, then retry.', '等待回复超时，请检查连接后重试。'],
  network: ['Could not reach the Mac backend. Check that it is running and on the same network.', '无法连接到 Mac。请确认服务已启动，且手机和 Mac 连接同一网络。'],
  provider_auth: ['DeepSeek did not accept the key. Check the Mac configuration.', 'DeepSeek 未接受密钥，请检查 Mac 配置。'],
  provider_balance: ['The DeepSeek account has insufficient balance.', 'DeepSeek 账户余额不足。'],
  provider_model: ['DeepSeek could not find the configured model.', 'DeepSeek 找不到所配置的模型。'],
  provider_rate_limited: ['DeepSeek is busy. Wait before retrying.', 'DeepSeek 正忙，请稍后重试。'],
  provider_budget_limit: ['The approved test budget has been reached.', '已达到获准的测试预算。'],
  provider_budget_unavailable: ['The test usage log is unavailable.', '无法访问测试用量记录。'],
  provider_input_limit: ['This message is too large for the current model test. Start a new conversation with a shorter message.', '这条消息超出当前模型测试的长度限制，请用较短的消息开始新对话。'],
  provider_test_limit: ['The approved model call limit has been reached.', '已达到获准的模型调用次数。'],
  provider_timeout: ['DeepSeek took too long. Check the backend before retrying.', 'DeepSeek 回复超时，请检查服务后重试。'],
  provider_truncated: ['DeepSeek returned an incomplete reply.', 'DeepSeek 的回复不完整。'],
  provider_invalid_response: ['DeepSeek did not return a usable reply.', 'DeepSeek 未返回可用的回复。'],
  provider_network: ['The Mac backend could not reach DeepSeek.', 'Mac 上的服务无法连接 DeepSeek。'],
  provider_unavailable: ['DeepSeek is temporarily unavailable.', 'DeepSeek 暂时无法使用。'],
  invalid_locale: ['The selected language is unsupported.', '服务暂不支持所选语言。'],
};

export type ReplyErrorCode = keyof typeof replyErrors;
