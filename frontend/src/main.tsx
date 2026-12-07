import { CSPProvider } from "@base-ui/react/csp-provider";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { pageFor } from "./app/pages";
import { PAGES } from "./app/routes";
import { SessionProvider, useSession } from "./app/session";
import { Shell } from "./app/Shell";
import { KeyDialog } from "./key/KeyDialog";
import { KeyPage } from "./key/KeyPage";
// The canvas's two typefaces, served from this origin (design 8.6): only
// the weights the artboards use.
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "./styles/global.css";

/** The key dialog opens over whatever page is open when the service
    refuses the key (design 8.6). The key page asks for the key itself. */
function KeyDialogOverPages() {
  const session = useSession();
  const location = useLocation();
  const onKeyPage = location.pathname === "/key";
  return (
    <KeyDialog
      open={session.asking && !onKeyPage}
      onOpenChange={(open) => {
        if (!open) session.dismiss();
      }}
    />
  );
}

function Root() {
  return (
    <SessionProvider>
      <Outlet />
      <KeyDialogOverPages />
    </SessionProvider>
  );
}

const router = createBrowserRouter(
  [
    {
      path: "/",
      element: <Root />,
      children: [
        { path: "key", element: <KeyPage /> },
        {
          element: <Shell />,
          children: [
            // /app/ itself is Reports: the shell sends it there.
            { index: true, element: null },
            // The shell finds the page in the same table and shows the
            // not-found state for anything else, a row's number that is
            // not one included.
            ...PAGES.map((route) => ({ path: route.path, element: pageFor(route) })),
            { path: "*", element: null },
          ],
        },
      ],
    },
  ],
  // Addresses are real paths under /app/ (design 8.6).
  { basename: "/app" },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Base UI adds no style element; its scrollbar rules are in global.css. */}
    <CSPProvider disableStyleElements>
      <RouterProvider router={router} />
    </CSPProvider>
  </StrictMode>,
);
