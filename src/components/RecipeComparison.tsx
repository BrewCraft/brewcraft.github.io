import { useState, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableCaption,
} from "@/components/ui/table";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Download, FileText, ChevronLeft, ChevronRight, ArrowLeftRight, TrendingUp, TrendingDown, Minus, X } from "lucide-react";
import { compareRecipeVersions, type Recipe, type DiffItem, type RecipeDiffResult, recipeStats } from "@/lib/recipe-calc";
import { jsPDF } from "jspdf";

interface RecipeComparisonProps {
  base: Recipe;
  compare: Recipe;
  onClose?: () => void;
  isOpen?: boolean;
}

const STAT_LABELS: Record<string, { label: string; format: (v: number) => string; higherIsBetter?: boolean }> = {
  og: { label: "OG", format: (v) => v.toFixed(3), higherIsBetter: false },
  fg: { label: "FG", format: (v) => v.toFixed(3), higherIsBetter: false },
  abv: { label: "ABV", format: (v) => `${v.toFixed(1)}%`, higherIsBetter: true },
  ibu: { label: "IBU", format: (v) => v.toFixed(0), higherIsBetter: null },
  srm: { label: "SRM", format: (v) => v.toFixed(1), higherIsBetter: null },
  ebc: { label: "EBC", format: (v) => (v * 1.97).toFixed(1), higherIsBetter: null },
  cost: { label: "Custo", format: (v) => `R$ ${v.toFixed(2)}`, higherIsBetter: false },
  buGu: { label: "BU:GU", format: (v) => v.toFixed(2), higherIsBetter: null },
  rbr: { label: "RBR", format: (v) => v.toFixed(2), higherIsBetter: null },
  calories: { label: "Calorias/100ml", format: (v) => v.toFixed(0), higherIsBetter: null },
};

function DeltaBadge({ oldVal, newVal, higherIsBetter, format }: { oldVal: number; newVal: number; higherIsBetter: boolean | null; format: (v: number) => string }) {
  const delta = newVal - oldVal;
  const absDelta = Math.abs(delta);
  const pct = oldVal !== 0 ? (absDelta / Math.abs(oldVal)) * 100 : 0;

  if (delta === 0) {
    return <Badge variant="outline" className="text-xs">=</Badge>;
  }

  const isImprovement = higherIsBetter === null ? false : higherIsBetter ? delta > 0 : delta < 0;
  const isRegression = higherIsBetter === null ? false : higherIsBetter ? delta < 0 : delta > 0;

  return (
    <Badge
      variant={isImprovement ? "default" : isRegression ? "destructive" : "secondary"}
      className="text-xs gap-1"
    >
      {isImprovement ? <TrendingUp className="h-3 w-3" /> : isRegression ? <TrendingDown className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
      {delta > 0 ? "+" : ""}{format(delta)} ({pct.toFixed(1)}%)
    </Badge>
  );
}

function DiffItemRow({ item }: { item: DiffItem }) {
  const typeColors = {
    added: "bg-green-100 text-green-800 border-green-300",
    removed: "bg-red-100 text-red-800 border-red-300",
    modified: "bg-yellow-100 text-yellow-800 border-yellow-300",
    unchanged: "bg-gray-100 text-gray-700 border-gray-300",
  };

  const typeIcons = {
    added: <TrendingUp className="h-3 w-3 text-green-600" />,
    removed: <TrendingDown className="h-3 w-3 text-red-600" />,
    modified: <ArrowLeftRight className="h-3 w-3 text-yellow-600" />,
    unchanged: <Minus className="h-3 w-3 text-gray-400" />,
  };

  return (
    <TableRow className={typeColors[item.type]}>
      <TableCell className="font-medium">{item.name}</TableCell>
      <TableCell>
        <Badge variant="outline" className={typeColors[item.type].replace("bg-", "bg-").replace("text-", "text-").replace("border-", "border-")} style={{ fontSize: "10px" }}>
          {typeIcons[item.type]}
          {item.type.charAt(0).toUpperCase() + item.type.slice(1)}
        </Badge>
      </TableCell>
      <TableCell className="text-sm font-mono">{item.detail}</TableCell>
    </TableRow>
  );
}

function StatsComparisonTable({ diff, baseStats, compareStats }: { diff: RecipeDiffResult; baseStats: ReturnType<typeof recipeStats>; compareStats: ReturnType<typeof recipeStats> }) {
  const statKeys = Object.keys(STAT_LABELS) as Array<keyof typeof STAT_LABELS>;

  return (
    <Table>
      <TableCaption className="text-left font-medium mb-2">Comparação de Estatísticas</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Estatística</TableHead>
          <TableHead className="text-right">{base.name || "Base"}</TableHead>
          <TableHead className="text-right">{compare.name || "Comparação"}</TableHead>
          <TableHead className="text-center">Delta</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {statKeys.map((key) => {
          const { label, format, higherIsBetter } = STAT_LABELS[key];
          const oldVal = diff.stats[key as keyof typeof diff.stats]?.old ?? (baseStats as Record<string, number>)[key] ?? 0;
          const newVal = diff.stats[key as keyof typeof diff.stats]?.new ?? (compareStats as Record<string, number>)[key] ?? 0;
          return (
            <TableRow key={key}>
              <TableCell className="font-medium">{label}</TableCell>
              <TableCell className="text-right font-mono">{format(oldVal)}</TableCell>
              <TableCell className="text-right font-mono">{format(newVal)}</TableCell>
              <TableCell className="text-center">
                <DeltaBadge oldVal={oldVal} newVal={newVal} higherIsBetter={higherIsBetter} format={format} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function IngredientComparisonTable({ title, items, emptyMessage }: { title: string; items: DiffItem[]; emptyMessage: string }) {
  const hasChanges = items.some((i) => i.type !== "unchanged");
  const [isOpen, setIsOpen] = useState(hasChanges);

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger className="w-full bg-muted p-3 rounded-lg flex items-center justify-between hover:bg-accent transition-colors">
        <span className="font-semibold text-lg">{title}</span>
        <div className="flex items-center gap-2">
          {hasChanges && (
            <Badge variant="outline" className="text-xs">
              {items.filter((i) => i.type === "added").length} adicionados
            </Badge>
          )}
          {hasChanges && (
            <Badge variant="destructive" className="text-xs">
              {items.filter((i) => i.type === "removed").length} removidos
            </Badge>
          )}
          {hasChanges && (
            <Badge variant="secondary" className="text-xs">
              {items.filter((i) => i.type === "modified").length} modificados
            </Badge>
          )}
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 overflow-hidden">
        {items.length === 0 ? (
          <p className="text-muted-foreground text-center py-4">{emptyMessage}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ingrediente</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Detalhes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, idx) => (
                <DiffItemRow key={`${title}-${idx}`} item={item} />
              ))}
            </TableBody>
          </Table>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function GeneralInfoComparison({ diff }: { diff: RecipeDiffResult }) {
  if (diff.general.length === 0) {
    return <p className="text-muted-foreground text-center py-4">Nenhuma alteração nas informações gerais.</p>;
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Campo</TableHead>
          <TableHead>Alteração</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {diff.general.map((item, idx) => (
          <TableRow key={idx} className="bg-yellow-50">
            <TableCell className="font-medium">{item.name}</TableCell>
            <TableCell className="text-sm font-mono">{item.detail}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function MashStepsComparison({ diff }: { diff: RecipeDiffResult }) {
  if (diff.mashSteps.length === 0) {
    return <p className="text-muted-foreground text-center py-4">Nenhuma alteração nos passos da mostura.</p>;
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Passo</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Detalhes</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {diff.mashSteps.map((item, idx) => (
          <DiffItemRow key={idx} item={item} />
        ))}
      </TableBody>
    </Table>
  );
}

function exportComparisonPdf(diff: RecipeDiffResult, base: Recipe, compare: Recipe, baseStats: ReturnType<typeof recipeStats>, compareStats: ReturnType<typeof recipeStats>) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const ML = 15;
  const MR = 195;
  const MT = 20;
  const CONTENT_BOTTOM = 268;
  const PRIMARY = [45, 110, 175] as const;
  const GRAY = [120, 120, 120] as const;
  const BLACK = [30, 30, 30] as const;
  const LIGHT = [240, 240, 240] as const;
  const GREEN = [34, 197, 94] as const;
  const RED = [239, 68, 68] as const;
  const YELLOW = [234, 179, 8] as const;

  const addPage = (): number => {
    doc.addPage();
    drawHeader(doc, `Comparação: ${base.name} vs ${compare.name}`);
    return MT + 14;
  };

  function drawHeader(doc: jsPDF, title: string) {
    doc.setFillColor(...PRIMARY);
    doc.rect(0, 0, 210, 12, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text("BrewCraft", ML, 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const ts = new Date().toLocaleDateString("pt-BR");
    doc.text(ts, MR, 8, { align: "right" });

    doc.setTextColor(...BLACK);
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text(title, ML, MT + 4);
  }

  function sectionTitle(doc: jsPDF, text: string, y: number): number {
    doc.setFillColor(...LIGHT);
    doc.rect(ML, y - 4, MR - ML, 7, "F");
    doc.setFillColor(...PRIMARY);
    doc.rect(ML, y - 4, 2, 7, "F");
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...BLACK);
    doc.text(text, ML + 4, y);
    return y + 7;
  }

  function drawTable(
    doc: jsPDF,
    headers: string[],
    rows: string[][],
    colWidths: number[],
    startX: number,
    startY: number
  ): number {
    let y = startY;
    const rowH = 6;
    const headerH = 7;

    doc.setFillColor(...PRIMARY);
    doc.rect(startX, y - 5, colWidths.reduce((a, b) => a + b, 0), headerH, "F");
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(255, 255, 255);
    let cx = startX + 1;
    for (let i = 0; i < headers.length; i++) {
      doc.text(headers[i], cx, y);
      cx += colWidths[i];
    }
    y += headerH - 1;

    doc.setFont("helvetica", "normal");
    let altRow = false;
    for (const row of rows) {
      if (y > CONTENT_BOTTOM) y = addPage();
      if (altRow) {
        doc.setFillColor(248, 248, 248);
        doc.rect(startX, y - 4.5, colWidths.reduce((a, b) => a + b, 0), rowH, "F");
      }
      doc.setTextColor(...BLACK);
      cx = startX + 1;
      for (let i = 0; i < row.length; i++) {
        const cell = row[i] ?? "";
        const maxW = colWidths[i] - 2;
        const clipped = doc.splitTextToSize(cell, maxW)[0] as string;
        doc.text(clipped, cx, y);
        cx += colWidths[i];
      }
      y += rowH;
      altRow = !altRow;
    }
    return y + 2;
  }

  let y = MT + 16;
  drawHeader(doc, `Comparação: ${base.name} vs ${compare.name}`);

  // Stats
  y = sectionTitle(doc, "Estatísticas", y);
  const statRows = Object.entries(STAT_LABELS).map(([key, { label, format }]) => {
    const oldVal = diff.stats[key as keyof typeof diff.stats]?.old ?? 0;
    const newVal = diff.stats[key as keyof typeof diff.stats]?.new ?? 0;
    const delta = newVal - oldVal;
    const pct = oldVal !== 0 ? (Math.abs(delta) / Math.abs(oldVal)) * 100 : 0;
    return [
      label,
      format(oldVal),
      format(newVal),
      `${delta > 0 ? "+" : ""}${format(delta)} (${pct.toFixed(1)}%)`,
    ];
  });
  y = drawTable(doc, ["Estatística", base.name, compare.name, "Delta"], statRows, [50, 35, 35, 50], ML, y);

  // General
  if (diff.general.length > 0) {
    if (y > CONTENT_BOTTOM) y = addPage();
    y = sectionTitle(doc, "Informações Gerais", y);
    const genRows = diff.general.map((g) => [g.name, g.detail]);
    y = drawTable(doc, ["Campo", "Alteração"], genRows, [50, 120], ML, y);
  }

  // Fermentables
  if (diff.fermentables.some((f) => f.type !== "unchanged")) {
    if (y > CONTENT_BOTTOM) y = addPage();
    y = sectionTitle(doc, "Fermentáveis", y);
    const fermRows = diff.fermentables
      .filter((f) => f.type !== "unchanged")
      .map((f) => [f.name, f.type.toUpperCase(), f.detail]);
    y = drawTable(doc, ["Nome", "Status", "Detalhes"], fermRows, [50, 25, 100], ML, y);
  }

  // Hops
  if (diff.hops.some((h) => h.type !== "unchanged")) {
    if (y > CONTENT_BOTTOM) y = addPage();
    y = sectionTitle(doc, "Lúpulos", y);
    const hopRows = diff.hops
      .filter((h) => h.type !== "unchanged")
      .map((h) => [h.name, h.type.toUpperCase(), h.detail]);
    y = drawTable(doc, ["Nome", "Status", "Detalhes"], hopRows, [50, 25, 100], ML, y);
  }

  // Yeasts
  if (diff.yeasts.some((y_) => y_.type !== "unchanged")) {
    if (y > CONTENT_BOTTOM) y = addPage();
    y = sectionTitle(doc, "Leveduras", y);
    const yeastRows = diff.yeasts
      .filter((y_) => y_.type !== "unchanged")
      .map((y_) => [y_.name, y_.type.toUpperCase(), y_.detail]);
    y = drawTable(doc, ["Nome", "Status", "Detalhes"], yeastRows, [50, 25, 100], ML, y);
  }

  // Miscs
  if (diff.miscs.some((m) => m.type !== "unchanged")) {
    if (y > CONTENT_BOTTOM) y = addPage();
    y = sectionTitle(doc, "Outros Ingredientes", y);
    const miscRows = diff.miscs
      .filter((m) => m.type !== "unchanged")
      .map((m) => [m.name, m.type.toUpperCase(), m.detail]);
    y = drawTable(doc, ["Nome", "Status", "Detalhes"], miscRows, [50, 25, 100], ML, y);
  }

  // Mash steps
  if (diff.mashSteps.length > 0) {
    if (y > CONTENT_BOTTOM) y = addPage();
    y = sectionTitle(doc, "Passos da Mostura", y);
    const mashRows = diff.mashSteps.map((m) => [m.name, m.type.toUpperCase(), m.detail]);
    y = drawTable(doc, ["Passo", "Status", "Detalhes"], mashRows, [50, 25, 100], ML, y);
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LIGHT);
    doc.setLineWidth(0.3);
    doc.line(ML, 280, MR, 280);
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...GRAY);
    doc.text("BrewCraft", ML, 284);
    doc.text(`Página ${p} de ${totalPages}`, MR, 284, { align: "right" });
  }

  doc.save(`Comparacao_${base.name.replace(/[/\\:*?"<>|]/g, "_")}_vs_${compare.name.replace(/[/\\:*?"<>|]/g, "_")}.pdf`);
}

function exportComparisonJson(diff: RecipeDiffResult, base: Recipe, compare: Recipe) {
  const data = {
    base: { id: base.id, name: base.name, version: base.version },
    compare: { id: compare.id, name: compare.name, version: compare.version },
    comparedAt: new Date().toISOString(),
    hasChanges: diff.hasChanges,
    general: diff.general,
    stats: diff.stats,
    fermentables: diff.fermentables,
    hops: diff.hops,
    yeasts: diff.yeasts,
    miscs: diff.miscs,
    mashSteps: diff.mashSteps,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Comparacao_${base.name.replace(/[/\\:*?"<>|]/g, "_")}_vs_${compare.name.replace(/[/\\:*?"<>|]/g, "_")}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function RecipeComparison({ base, compare, onClose, isOpen = true }: RecipeComparisonProps) {
  const diff = useMemo(() => compareRecipeVersions(base, compare), [base, compare]);
  const baseStats = useMemo(() => recipeStats(base), [base]);
  const compareStats = useMemo(() => recipeStats(compare), [compare]);

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose?.()}>
      <DialogContent className="max-w-6xl max-h-[90vh] p-0 overflow-hidden">
        <DialogHeader className="p-4 border-b flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8">
              <X className="h-4 w-4" />
            </Button>
            <div>
              <DialogTitle className="text-lg">Comparação de Receitas</DialogTitle>
              <p className="text-sm text-muted-foreground">
                {base.name} (v{base.version || "1.0"}) ↔ {compare.name} (v{compare.version || "1.0"})
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => exportComparisonJson(diff, base, compare)}>
              <FileText className="h-4 w-4 mr-2" />JSON
            </Button>
            <Button variant="default" size="sm" onClick={() => exportComparisonPdf(diff, base, compare, baseStats, compareStats)}>
              <Download className="h-4 w-4 mr-2" />PDF
            </Button>
          </div>
        </DialogHeader>

        <div className="p-4 overflow-y-auto max-h-[calc(90vh-140px)]">
          <div className="space-y-6">
            {/* Stats Comparison */}
            <section>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <ArrowLeftRight className="h-5 w-5" />
                Estatísticas
              </h3>
              <StatsComparisonTable diff={diff} baseStats={baseStats} compareStats={compareStats} />
            </section>

            {/* General Info */}
            <section>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                Informações Gerais
              </h3>
              <GeneralInfoComparison diff={diff} />
            </section>

            {/* Fermentables */}
            <section>
              <IngredientComparisonTable
                title="Fermentáveis"
                items={diff.fermentables}
                emptyMessage="Nenhum fermentável em nenhuma das receitas."
              />
            </section>

            {/* Hops */}
            <section>
              <IngredientComparisonTable
                title="Lúpulos"
                items={diff.hops}
                emptyMessage="Nenhum lúpulo em nenhuma das receitas."
              />
            </section>

            {/* Yeasts */}
            <section>
              <IngredientComparisonTable
                title="Leveduras"
                items={diff.yeasts}
                emptyMessage="Nenhuma levedura em nenhuma das receitas."
              />
            </section>

            {/* Miscs */}
            <section>
              <IngredientComparisonTable
                title="Outros Ingredientes"
                items={diff.miscs}
                emptyMessage="Nenhum ingrediente adicional em nenhuma das receitas."
              />
            </section>

            {/* Mash Steps */}
            <section>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                Passos da Mostura
              </h3>
              <MashStepsComparison diff={diff} />
            </section>
          </div>
        </div>

        <DialogFooter className="p-4 border-t justify-end">
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default RecipeComparison;
