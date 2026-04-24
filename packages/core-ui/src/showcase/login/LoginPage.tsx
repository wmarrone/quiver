import { GalleryVerticalEnd } from "lucide-react";
import { LoginForm } from "./login-form";

export function LoginPage() {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center gap-2 md:justify-start">
          <a href="/" className="flex items-center gap-2 font-medium">
            <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <GalleryVerticalEnd className="size-4" />
            </div>
            Quiver
          </a>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-xs">
            <LoginForm />
          </div>
        </div>
      </div>
      <div className="relative hidden bg-muted lg:block">
        <svg
          className="absolute inset-0 h-full w-full object-cover text-muted-foreground/10"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 800 600"
          preserveAspectRatio="xMidYMid slice"
        >
          <rect width="800" height="600" fill="currentColor" />
          <g fill="none" stroke="hsl(var(--border))" strokeWidth="1.5" opacity="0.4">
            {Array.from({ length: 10 }).map((_, i) => (
              <line key={`h${i}`} x1="0" y1={i * 70} x2="800" y2={i * 70} />
            ))}
            {Array.from({ length: 13 }).map((_, i) => (
              <line key={`v${i}`} x1={i * 70} y1="0" x2={i * 70} y2="600" />
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}
