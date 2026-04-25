import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "../../components/ui/breadcrumb";
import { Button } from "../../components/ui/button";
import { Separator } from "../../components/ui/separator";
import { useSidebar } from "../../components/ui/sidebar";
import { ThemeToggle } from "./theme-toggle";
import { PanelLeftIcon } from "lucide-react";

interface SiteHeaderProps {
  title?: string;
  theme?: "light" | "dark";
  onThemeToggle?: () => void;
}

export function SiteHeader({
  title = "Dashboard",
  theme = "light",
  onThemeToggle,
}: SiteHeaderProps) {
  const { toggleSidebar } = useSidebar();

  return (
    <header className="sticky top-0 z-50 flex w-full items-center border-b border-border/50 bg-background/70 backdrop-blur-md supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-(--header-height) w-full items-center gap-2 px-4">
        <Button
          className="size-8"
          variant="ghost"
          size="icon"
          onClick={toggleSidebar}
        >
          <PanelLeftIcon />
        </Button>
        <Separator
          orientation="vertical"
          className="mr-2 data-[orientation=vertical]:h-4"
        />
        <Breadcrumb className="hidden sm:block">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbPage>{title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="ml-auto flex items-center gap-2">
          {onThemeToggle && (
            <ThemeToggle theme={theme} onToggle={onThemeToggle} />
          )}
        </div>
      </div>
    </header>
  );
}
