import * as React from "react";

export type SidebarContextValue = {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
  isPinned: boolean;
  setIsPinned: (pinned: boolean) => void;
  togglePin: () => void;
  isHovering: boolean;
  setIsHovering: (hovering: boolean) => void;
  isHoveringEdge: boolean;
  setIsHoveringEdge: (hovering: boolean) => void;
};

export const SidebarContext = React.createContext<SidebarContextValue | null>(null);

export function useSidebar() {
  const context = React.useContext(SidebarContext);
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.");
  }

  return context;
}
