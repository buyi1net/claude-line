// stdin 读取：250ms 首字节超时 + 30ms 静默早解析 + 256KB 上限。
// 模式借自 claude-hud src/stdin.ts：statusline 必须快速失败，不能挂死等输入。

export async function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    let idleTimer: NodeJS.Timeout | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (idleTimer) clearTimeout(idleTimer);
      clearTimeout(firstTimer);
      try {
        process.stdin.destroy();
      } catch {
        /* 忽略关闭异常 */
      }
      resolve(ok ? data : '');
    };

    // 首字节超时：宿主没喂数据就快速退出，宁可整行收起
    const firstTimer = setTimeout(() => finish(false), 250);

    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      data += chunk;
      if (data.length > 256 * 1024) {
        finish(true);
        return;
      }
      // 静默早解析：JSON 传完后停 30ms 即认为发完，不等流关闭
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => finish(true), 30);
    });
    process.stdin.on('end', () => finish(true));
    process.stdin.on('error', () => finish(false));
  });
}

export async function readStdinJson(): Promise<any> {
  const raw = await readStdin();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
