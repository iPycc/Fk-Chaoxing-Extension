// Background-only image reads.
const AIImages = {
  async prepareMessages(config, messages, signal) {
    signal.throwIfAborted();
    const images = new Map();
    let imageBytes = 0;
    try {
      const prepared = [];
      for (const message of messages) {
        if (!Array.isArray(message.content)) {
          prepared.push(message);
          continue;
        }
        const content = [];
        for (const part of message.content) {
          const url = part.type === 'image_url' ? part.image_url.url : '';
          if (url) {
            imageBytes += url.length;
            if (imageBytes > 32 * 1024 * 1024) throw new Error('单次请求图片过多，请减少每批题目数');
          }
          if (!/^https?:\/\//i.test(url)) {
            content.push(part);
            continue;
          }
          signal.throwIfAborted();
          if (!images.has(url)) images.set(url, await this.read(url, signal));
          imageBytes += images.get(url).length;
          if (imageBytes > 32 * 1024 * 1024) throw new Error('单次请求图片过多，请减少每批题目数');
          content.push({ ...part, image_url: { ...part.image_url, url: images.get(url) } });
        }
        prepared.push({ ...message, content });
      }
      signal.throwIfAborted();
      return prepared;
    } finally { images.clear(); }
  },

  detectMimeType(bytes) {
    const matches = (signature, offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
    if (matches([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
    if (matches([0xff, 0xd8, 0xff])) return 'image/jpeg';
    const header = String.fromCharCode(...bytes.subarray(0, 12));
    if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'image/gif';
    if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
    return '';
  },

  async read(source, signal) {
    const { origin } = AIConfig.endpoint(source, true);
    signal.throwIfAborted();
    try {
      const response = await AIProtocol.request(source, null, { credentials: 'include', cache: 'no-store', signal });
      signal.throwIfAborted();
      if (!response.ok) {
        await response.body?.cancel();
        throw Object.assign(new Error(`图片读取失败（${origin}，HTTP ${response.status}）`), {
          retryable: response.status === 408 || response.status === 429 || response.status >= 500
        });
      }
      const bytes = await AIProtocol.bytes(response, 8 * 1024 * 1024);
      signal.throwIfAborted();
      if (!bytes.length) throw new Error(`图片读取失败（${origin}）：图片内容为空`);
      // Some Chaoxing formula images are PNG files served as Content-Type: invalid.
      const mimeType = this.detectMimeType(bytes);
      if (!mimeType) {
        const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        throw new Error(`图片读取失败（${origin}）：未返回支持的图片类型（响应类型：${contentType || '未提供'}），请检查登录状态和图片格式（PNG、JPEG、GIF、WebP）`);
      }
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      return `data:${mimeType};base64,${btoa(binary)}`;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof TypeError) throw Object.assign(new Error(`图片读取失败（${origin}）：网络错误，请检查图片访问权限和登录状态`), { retryable: true });
      throw error;
    }
  }
};
