import * as React from "react";
import { Info } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { sectionHelp, type SectionHelpEntry } from "@/lib/sectionHelp";

interface SectionInfoButtonProps {
  sectionId: string;
}

export function SectionInfoButton({ sectionId }: SectionInfoButtonProps) {
  const entry: SectionHelpEntry | undefined = sectionHelp[sectionId];
  const [open, setOpen] = React.useState(false);

  if (!entry) return null;

  return (
    <>
      <Button
        variant="outline"
        size="icon"
        className="h-11 w-11 rounded-lg"
        onClick={() => setOpen(true)}
        aria-label={`Informações sobre ${entry.title}`}
        title={entry.title}
      >
        <Info className="h-5 w-5 shrink-0" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Info className="h-5 w-5 text-primary shrink-0" />
              {entry.title}
            </DialogTitle>
            <DialogDescription>{entry.purpose}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm leading-relaxed">
            <p className="font-semibold text-foreground">O que ela faz</p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground">
              {entry.features.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
            {entry.tip && (
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                <p className="text-xs font-semibold text-primary uppercase tracking-wider">
                  Dica rápida
                </p>
                <p className="text-sm text-muted-foreground mt-1">{entry.tip}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} className="w-full">
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
