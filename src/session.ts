import type { State } from "./data";
export async function request(path: string, body?: unknown) {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  if (!response.ok) {
    if (response.status === 401 && path !== "login")
      window.dispatchEvent(new Event("hub-expired"));
    if (response.status === 400) {
      const { error } = await response.json();
      throw new Error(error || "工作区格式不正确，请检查输入");
    }
    throw new Error(
      response.status === 401
        ? path === "login"
          ? "用户名或密码错误"
          : "登录已过期，请重新登录"
        : response.status === 429
          ? "尝试次数过多，请稍后再试"
          : response.status === 409
            ? "数据已在其他窗口更改，请刷新后重试"
            : response.status === 413
              ? "提交内容过大"
              : "服务请求失败，请重试",
    );
  }
  return response.json();
}
export type Task = {
  id: string;
  uid: string;
  status: string;
  events: string[];
  notes: string;
  channel: string;
  mode: string;
  meta?: { v: string; b: string; arch: string; min: string; sparkle: string };
  proof?: { size: number; sha256: string };
  error?: string;
  notaryId?: string;
  notaryStatus?: string;
  ticketReused?: boolean;
  created: number;
};
export type Workspace = {
  jobs?: Task[];
  devices?: {
    id: string;
    uid: string;
    code: string;
    status: string;
    name: string;
    deadline: number;
  }[];
  profile?: string;
  tools?: boolean;
  live?: boolean;
  local?: string;
  counts?: import("./data").Counts;
  state: State | null;
  revision: number;
};
export const message = (e: unknown) =>
  e instanceof Error && !(e instanceof TypeError)
    ? e.message
    : "无法连接服务，请检查网络后重试";
