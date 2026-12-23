import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "./components/ui/sonner";
import { Session } from "./login";
import "./style.css";

const Hub = lazy(() => import("./hub"));
createRoot(document.getElementById("root")!).render(
  <>
    <Session>
      {(workspace, logout) => (
        <Suspense
          fallback={
            <div role="status" className="grid h-screen place-items-center">
              正在加载工作台…
            </div>
          }
        >
          <Hub workspace={workspace} logout={logout} />
        </Suspense>
      )}
    </Session>
    <Toaster />
  </>,
);
