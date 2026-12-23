// 内网 HTTP 没有异步剪贴板接口。保持在点击事件中同步执行兼容路径，
// 临时选区需位于当前弹窗内，避免被 Radix 的焦点限制拦截。
export async function copyText(text: string, trigger: HTMLButtonElement) {
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError")
      return false;
  }

  const field = document.createElement("textarea");
  field.readOnly = true;
  field.value = text;
  field.tabIndex = -1;
  field.style.cssText =
    "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  const scope = trigger.closest('[role="dialog"]') ?? document.body;
  try {
    scope.append(field);
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    trigger.focus({ preventScroll: true });
  }
}
