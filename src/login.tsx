import { useState, useEffect, type ReactNode } from "react";
import {
  UserRound,
  LockKeyhole,
  Eye,
  EyeOff,
  LoaderCircle,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { Downloads } from "./downloads";
import { Logo } from "./brand";
import { message, request, type Workspace } from "./session";

function Artwork() {
  return (
    <svg viewBox="0 0 680 500" className="art" aria-hidden="true">
      <defs>
        <linearGradient id="surface" x1="0" y1="0" x2="0.85" y2="1">
          <stop stopColor="#8de0ff" />
          <stop offset=".38" stopColor="#438eff" />
          <stop offset="1" stopColor="#164ce9" />
        </linearGradient>
        <linearGradient id="rim">
          <stop stopColor="#387eff" />
          <stop offset=".42" stopColor="#1546de" />
          <stop offset=".5" stopColor="#488dff" />
          <stop offset=".6" stopColor="#163ee2" />
          <stop offset="1" stopColor="#529dff" />
        </linearGradient>
        <linearGradient id="glass" x2="0.15" y2="1">
          <stop stopColor="#ecf9ff" />
          <stop offset=".68" stopColor="#8bbcff" />
          <stop offset="1" stopColor="#d9edff" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#8bbcff" />
          <stop offset=".4" stopColor="#bad9ff" />
          <stop offset=".5" stopColor="white" />
          <stop offset=".72" stopColor="#80afff" />
          <stop offset="1" stopColor="#b3dfff" />
        </linearGradient>
        <path
          id="slab"
          d="M-158 -16L-31 -86Q0 -103 31 -86L158 -16Q187 0 158 16L31 86Q0 103 -31 86L-158 16Q-187 0 -158 -16Z"
        />
        <path
          id="lip"
          d="M-172.5 0V17Q-172.5 25 -158 33L-31 103Q0 120 31 103L158 33Q172.5 25 172.5 17V0Z"
        />
        <filter id="haze" x="-50%" width="200%" y="-60%" height="240%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
        <path id="star" d="M0 -44Q6 -6 44 0Q6 6 0 44Q-6 6 -44 0Q-6 -6 0 -44" />
      </defs>
      <g transform="translate(340 254)">
        <g fill="none" stroke="#8ebdff" strokeWidth="1.3">
          {[0, 1].map((i) => (
            <ellipse
              key={i}
              rx={304 - i * 33}
              ry={122 - i * 18}
              transform={`rotate(${i ? 22 : -22})`}
              strokeDasharray={i ? "5 7" : "none"}
            />
          ))}
          <path
            strokeDasharray="3 6"
            d="M-119 -135V92M119 -135V92M0 -224V214"
          />
        </g>
        <use
          href="#slab"
          transform="translate(0 112)"
          fill="#316ae6"
          opacity=".28"
          filter="url(#haze)"
        />
        {[65, 0, -77].map((y, i) => (
          <g key={y} transform={"translate(0 " + y + ")"}>
            <use
              href="#lip"
              fill={i === 2 ? "url(#rim)" : "url(#edge)"}
              stroke={i === 2 ? "#3874ff" : "#fff"}
            />
            <use
              href="#slab"
              fill={i === 2 ? "url(#surface)" : "url(#glass)"}
              stroke={i === 2 ? "#a4d8ff" : "white"}
              strokeWidth="2"
            />
            {i !== 2 && (
              <>
                <use
                  href="#slab"
                  fill="none"
                  stroke="white"
                  opacity=".8"
                  transform="scale(.89)"
                />
                <use
                  href="#slab"
                  fill="#205ae3"
                  opacity=".38"
                  transform="scale(.75 .65)"
                  filter="url(#haze)"
                />
              </>
            )}
          </g>
        ))}
        <g transform="translate(-5 -76) scale(1.55 .99)" fill="white">
          <use href="#star" x="-7" y="4" />
          <use href="#star" transform="translate(29 -21) scale(.42)" />
          <use href="#star" transform="translate(31 19) scale(.24)" />
        </g>
        {[
          [225, -149, 6],
          [-206, 151, 5],
          [-161, -148, 4],
          [248, 70, 5],
          [0, 191, 4],
        ].map(([x, y, r]) => (
          <circle
            key={x}
            cx={x}
            cy={y}
            r={r}
            stroke="white"
            strokeWidth="2"
            fill="#4386ff"
          />
        ))}
        {[
          [194, -45, 0.44],
          [-224, -59, 0.31],
          [-154, 112, 0.22],
          [139, 146, 0.24],
          [-68, -192, 0.19],
        ].map(([x, y, s]) => (
          <use
            key={x}
            href="#star"
            transform={`translate(${x} ${y}) scale(${s})`}
            fill="#458aff"
          />
        ))}
      </g>
    </svg>
  );
}
function Login({ success }: { success: (expires: number) => Promise<void> }) {
  const [visible, set] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <div className="login">
      <div className="showcase">
        <Logo />
        <Artwork />
        <div>
          <h2>应用更新管理平台</h2>
          <p>集中管理应用版本、发布渠道与更新源</p>
        </div>
      </div>
      <div className="signin">
        <Button variant="ghost" className="absolute top-6 right-6" asChild>
          <a href="/downloads">返回下载平台</a>
        </Button>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const body = Object.fromEntries(new FormData(e.currentTarget));
            wait(true);
            fail("");
            try {
              const { expires } = await request("login", body);
              await success(expires);
              toast.success("登录成功");
            } catch (e) {
              fail(message(e));
              toast.error(message(e));
              wait(false);
            }
          }}
        >
          <h1>登录工作台</h1>
          <p>使用管理员账户登录 Sparkle Hub</p>
          <Label htmlFor="username">用户名</Label>
          <div className="login-field">
            <UserRound />
            <Input
              id="username"
              name="username"
              autoComplete="username"
              placeholder="请输入用户名"
              required
              autoFocus
            />
          </div>
          <Label htmlFor="password">密码</Label>
          <div className="login-field">
            <LockKeyhole />
            <Input
              id="password"
              name="password"
              autoComplete="current-password"
              type={visible ? "text" : "password"}
              placeholder="请输入密码"
              required
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={visible ? "隐藏密码" : "显示密码"}
              onClick={() => set(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          <div role="alert">{error}</div>
          <Button disabled={busy} type="submit">
            {busy ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <>
                登录
                <ArrowRight />
              </>
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
export function Session({
  children,
}: {
  children: (w: Workspace, logout: () => void) => ReactNode;
}) {
  const [admin, enter] = useState(location.pathname === "/admin");
  const [workspace, show] = useState<Workspace | null>(),
    [expires, setExpiry] = useState(0);
  async function load(end: number) {
    const data = await request("workspace");
    enter(true);
    setExpiry(end);
    show(data);
  }
  useEffect(() => {
    const expire = () => {
      setExpiry(0);
      show(null);
    };
    if (location.pathname === "/downloads") {
      show(null);
      return;
    }
    window.addEventListener("hub-expired", expire);
    async function start() {
      try {
        const session = await fetch("/api/session", { cache: "no-store" });
        if (session.status === 401) {
          expire();
          return;
        }
        if (!session.ok) throw new Error("无法检查登录状态");
        await load((await session.json()).expires);
      } catch (e) {
        expire();
        toast.error(message(e));
      }
    }
    void start();
    const refresh = () => {
      if (document.visibilityState === "visible") void start();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("hub-expired", expire);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(
      () => {
        show(null);
        toast.warning("登录已过期，请重新登录");
      },
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  async function logout() {
    try {
      await request("logout", {});
      setExpiry(0);
      show(null);
      enter(false);
      history.replaceState(null, "", "/");
      toast.success("已退出登录");
    } catch (e) {
      toast.error(message(e));
    }
  }
  if (workspace === undefined)
    return (
      <div className="grid h-screen place-items-center">
        <LoaderCircle className="animate-spin text-primary" />
      </div>
    );
  return workspace ? (
    children(workspace, logout)
  ) : admin ? (
    <Login success={load} />
  ) : (
    <Downloads />
  );
}
