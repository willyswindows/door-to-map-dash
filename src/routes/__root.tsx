import { Outlet, Link, createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1" },
      { title: "Field Sales — Door-to-Door Tracker" },
      { name: "description", content: "Mobile-first field sales app for door-to-door teams. Drop pins, track leads, and follow up." },
      { name: "author", content: "Field Sales" },
      { name: "theme-color", content: "#1e3a8a" },
      { property: "og:title", content: "Field Sales — Door-to-Door Tracker" },
      { property: "og:description", content: "Mobile-first field sales app for door-to-door teams. Drop pins, track leads, and follow up." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Field Sales — Door-to-Door Tracker" },
      { name: "twitter:description", content: "Mobile-first field sales app for door-to-door teams. Drop pins, track leads, and follow up." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/fe4ba0ed-1c6a-4829-bbb0-e74102782533/id-preview-b833942e--1496be60-1b38-4cf4-982c-de19142eb048.lovable.app-1776493764361.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/fe4ba0ed-1c6a-4829-bbb0-e74102782533/id-preview-b833942e--1496be60-1b38-4cf4-982c-de19142eb048.lovable.app-1776493764361.png" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  return (
    <AuthProvider>
      <Outlet />
      <Toaster position="top-center" richColors />
    </AuthProvider>
  );
}
