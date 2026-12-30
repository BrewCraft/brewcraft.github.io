import { useState, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel, AlertDialogFooter } from "@/components/ui/alert-dialog";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { QRCodeDisplay } from "@/components/ui/QRCodeDisplay";
import { toast } from "sonner";
import { format, addDays, parseISO, isBefore, isAfter, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Copy, Eye, Edit2, Trash2, MessageSquare, X, Filter, Calendar as CalendarIcon,
  Lock, Unlock, Share2, ExternalLink, Download, QrCode, Globe,
  ChevronDown, ChevronUp, MoreVertical, Plus, Loader2,
  AlertCircle, CheckCircle, Clock, User, FileText, Beaker,
  Search,
} from "lucide-react";
import { apiClient, type ShareLink, type ShareType, type ShareStatus, type CreateShareLinkRequest, type ShareComment, type Recipe, type Batch } from "@/lib/api-client";
import { useRecipes } from "@/lib/store";
import { useBatches } from "@/lib/store";

type ShareFilterType = "all" | "recipe" | "batch";
type ShareFilterStatus = "all" | "active" | "expired";

const EXPIRATION_OPTIONS = [
  { value: "never", label: "Nunca expira" },
  { value: "1d", label: "1 dia" },
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "custom", label: "Personalizado" },
] as const;

function getStatusBadge(status: ShareStatus, expiresAt?: string) {
  const now = new Date();
  const isExpired = expiresAt && isBefore(parseISO(expiresAt), now);

  if (status === "revoked") {
    return <Badge variant="destructive">Revogado</Badge>;
  }
  if (status === "expired" || isExpired) {
    return <Badge variant="secondary">Expirado</Badge>;
  }
  return <Badge variant="default">Ativo</Badge>;
}

function getShortToken(token: string) {
  return token.slice(0, 8) + "...";
}

function formatDate(dateStr: string) {
  try {
    return format(parseISO(dateStr), "dd/MM/yyyy HH:mm", { locale: ptBR });
  } catch {
    return dateStr;
  }
}

function formatDateOnly(dateStr: string) {
  try {
    return format(parseISO(dateStr), "dd/MM/yyyy", { locale: ptBR });
  } catch {
    return dateStr;
  }
}

function ShareLinkRow({
  share,
  onCopy,
  onEdit,
  onRevoke,
  onViewComments,
}: {
  share: ShareLink;
  onCopy: () => void;
  onEdit: () => void;
  onRevoke: () => void;
  onViewComments: () => void;
}) {
  const isExpired = share.expiresAt && isBefore(parseISO(share.expiresAt), new Date());

  return (
    <TableRow>
      <TableCell>
        <Badge variant={share.type === "recipe" ? "default" : "secondary"}>
          {share.type === "recipe" ? <FileText className="h-3 w-3 mr-1" /> : <Beaker className="h-3 w-3 mr-1" />}
          {share.type === "recipe" ? "Receita" : "Lote"}
        </Badge>
      </TableCell>
      <TableCell className="font-medium">{share.targetTitle}</TableCell>
      <TableCell>
        <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{getShortToken(share.token)}</code>
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{formatDate(share.createdAt)}</TableCell>
      <TableCell className="text-sm text-muted-foreground">
        {share.expiresAt ? formatDateOnly(share.expiresAt) : "Nunca"}
      </TableCell>
      <TableCell className="text-center font-mono tabular-nums">{share.viewCount}</TableCell>
      <TableCell>
        {share.password ? (
          <Badge variant="outline" className="gap-1">
            <Lock className="h-3 w-3" />
            Protegido
          </Badge>
        ) : (
          <Badge variant="outline" className="gap-1 text-muted-foreground">
            <Unlock className="h-3 w-3" />
            Público
          </Badge>
        )}
      </TableCell>
      <TableCell className="text-center">
        <Checkbox
          checked={share.allowComments}
          disabled
          aria-label="Comentários permitidos"
        />
      </TableCell>
      <TableCell>{getStatusBadge(share.status, share.expiresAt)}</TableCell>
      <TableCell>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56">
            <Button variant="ghost" className="w-full justify-start gap-2" onClick={onCopy}>
              <Copy className="h-4 w-4" />Copiar link
            </Button>
            <Button variant="ghost" className="w-full justify-start gap-2" onClick={onEdit}>
              <Edit2 className="h-4 w-4" />Editar configurações
            </Button>
            {share.allowComments && (
              <Button variant="ghost" className="w-full justify-start gap-2" onClick={onViewComments}>
                <MessageSquare className="h-4 w-4" />Ver comentários ({share.viewCount > 0 ? share.viewCount : 0})
              </Button>
            )}
            <Separator />
            <Button variant="ghost" className="w-full justify-start gap-2 text-destructive" onClick={onRevoke}>
              <Trash2 className="h-4 w-4" />Revogar link
            </Button>
          </PopoverContent>
        </Popover>
      </TableCell>
    </TableRow>
  );
}

function CreateShareDialog({
  open,
  onOpenChange,
  recipes,
  batches,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipes: Recipe[];
  batches: Batch[];
  onSuccess: () => void;
}) {
  const [type, setType] = useState<ShareType>("recipe");
  const [targetId, setTargetId] = useState("");
  const [expiration, setExpiration] = useState<"never" | "1d" | "7d" | "30d" | "custom">("never");
  const [customExpiresAt, setCustomExpiresAt] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);

  const items = type === "recipe" ? recipes : batches;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      let expiresAt: string | undefined;
      if (expiration !== "never" && expiration !== "custom") {
        const days = expiration === "1d" ? 1 : expiration === "7d" ? 7 : 30;
        expiresAt = addDays(new Date(), days).toISOString();
      } else if (expiration === "custom" && customExpiresAt) {
        expiresAt = new Date(customExpiresAt).toISOString();
      }

      const data: CreateShareLinkRequest = {
        type,
        targetId,
        expiresIn: expiration,
        customExpiresAt: expiresAt,
        password: password || undefined,
        allowComments,
      };

      const result = await apiClient.createShareLink(data);
      const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
      const fullUrl = `${baseUrl}/share/${type}/${result.token}`;

      setGeneratedUrl(fullUrl);
      setGeneratedToken(result.token);
      toast.success("Link de compartilhamento criado com sucesso!");
      onSuccess();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao criar link");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyUrl = async () => {
    if (generatedUrl) {
      await navigator.clipboard.writeText(generatedUrl);
      toast.success("Link copiado para a área de transferência!");
    }
  };

  const resetForm = () => {
    setTargetId("");
    setExpiration("never");
    setCustomExpiresAt("");
    setPassword("");
    setAllowComments(true);
    setGeneratedUrl(null);
    setGeneratedToken(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Criar Link de Compartilhamento</DialogTitle>
          <DialogDescription>
            Compartilhe suas receitas ou lotes com outros cervejeiros através de links seguros.
          </DialogDescription>
        </DialogHeader>

        {generatedUrl ? (
          <div className="space-y-4">
            <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
              <div className="flex items-center gap-2 text-green-800 dark:text-green-300 mb-2">
                <CheckCircle className="h-5 w-5" />
                <span className="font-semibold">Link criado com sucesso!</span>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Input
                  readOnly
                  value={generatedUrl}
                  className="flex-1 min-w-0 text-sm font-mono"
                />
                <Button variant="outline" size="sm" onClick={handleCopyUrl}>
                  <Copy className="h-4 w-4 mr-1" />Copiar
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(generatedUrl!)}>
                  <QrCode className="h-4 w-4 mr-1" />QR Code
                </Button>
              </div>
              <QRCodeDisplay
                data={generatedUrl}
                size={128}
                label={`Compartilhar ${type === "recipe" ? "receita" : "lote"}`}
                className="mx-auto mt-2"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={resetForm}>
                <Plus className="h-4 w-4 mr-2" />Criar outro link
              </Button>
              <Button onClick={() => onOpenChange(false)}>Fechar</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Tipo</Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="recipe">Receita</SelectItem>
                    <SelectItem value="batch">Lote</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{type === "recipe" ? "Receita" : "Lote"}</Label>
                <Select value={targetId} onValueChange={setTargetId} disabled={items.length === 0}>
                  <SelectTrigger>
                    <SelectValue placeholder={items.length === 0 ? "Nenhum disponível" : "Selecione..."} />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                    {items.length === 0 && (
                      <SelectItem disabled value="">
                        Nenhum {type === "recipe" ? "receita" : "lote"} cadastrado
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
                {items.length === 0 && (
                  <p className="text-sm text-muted-foreground mt-1">
                    Cadastre um {type === "recipe" ? "receita" : "lote"} primeiro
                  </p>
                )}
              </div>
            </div>

            <div>
              <Label>Expiração</Label>
              <Select value={expiration} onValueChange={setExpiration}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a expiração" />
                </SelectTrigger>
                <SelectContent>
                  {EXPIRATION_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {expiration === "custom" && (
              <div>
                <Label>Data de expiração personalizada</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className="w-full justify-start text-left font-normal"
                      type="button"
                    >
                      <CalendarIcon className="h-4 w-4 mr-2" />
                      {customExpiresAt ? formatDateOnly(customExpiresAt) : "Selecione uma data"}
                      <ChevronDown className="ml-auto h-4 w-4 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={customExpiresAt ? parseISO(customExpiresAt) : undefined}
                      onSelect={(date) => date && setCustomExpiresAt(date.toISOString())}
                      initialFocus
                      fromDate={new Date()}
                    />
                  </PopoverContent>
                </Popover>
              </div>
            )}

            <div>
              <Label className="flex items-center gap-2">
                <Input
                  type={showPassword ? "text" : "password"}
                  placeholder="Opcional"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowPassword(!showPassword)}
                  className="h-8"
                >
                  {showPassword ? <Eye className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </Label>
              <p className="text-sm text-muted-foreground mt-1">
                Deixe em branco para acesso público sem senha
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Checkbox
                id="allowComments"
                checked={allowComments}
                onCheckedChange={setAllowComments}
              />
              <Label htmlFor="allowComments" className="cursor-pointer">
                Permitir comentários neste link
              </Label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isLoading || !targetId}>
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Criando...
                  </>
                ) : (
                  <>
                    <Share2 className="h-4 w-4 mr-2" />
                    Criar Link
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CommentsDialog({
  open,
  onOpenChange,
  share,
  comments,
  onAddComment,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  share: ShareLink;
  comments: ShareComment[];
  onAddComment: (text: string) => Promise<void>;
}) {
  const [newComment, setNewComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    setIsSubmitting(true);
    try {
      await onAddComment(newComment.trim());
      setNewComment("");
      toast.success("Comentário adicionado!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao adicionar comentário");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>Comentários - {share.targetTitle}</DialogTitle>
          <DialogDescription>
            Token: {getShortToken(share.token)} • {comments.length} comentário(s)
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="h-[400px]">
          <div className="space-y-4">
            {comments.length === 0 ? (
              <div className="text-center text-muted-foreground py-8">
                <MessageSquare className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>Nenhum comentário ainda.</p>
              </div>
            ) : (
              comments.map((comment) => (
                <div key={comment.id} className="border-b border-border pb-4 last:border-0">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <User className="h-4 w-4 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{comment.authorName}</span>
                        {comment.authorEmail && (
                          <span className="text-xs text-muted-foreground">{comment.authorEmail}</span>
                        )}
                        <span className="text-xs text-muted-foreground">
                          {formatDate(comment.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm">{comment.text}</p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </ScrollArea>

        <Separator />
        <form onSubmit={handleSubmit} className="space-y-2">
          <Textarea
            placeholder="Escreva um comentário..."
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            rows={3}
            className="resize-none"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
            <Button type="submit" disabled={isSubmitting || !newComment.trim()}>
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Enviando...
                </>
              ) : (
                "Comentar"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditShareDialog({
  open,
  onOpenChange,
  share,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  share: ShareLink;
  onSave: (data: { expiresAt?: string; password?: string | null; allowComments?: boolean }) => Promise<void>;
}) {
  const [expiration, setExpiration] = useState<"never" | "1d" | "7d" | "30d" | "custom">("never");
  const [customExpiresAt, setCustomExpiresAt] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Editar Configurações</DialogTitle>
          <DialogDescription>
            Link: {getShortToken(share.token)} • {share.targetTitle}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={async (e) => {
          e.preventDefault();
          setIsLoading(true);
          try {
            let expiresAt: string | undefined;
            if (expiration !== "never" && expiration !== "custom") {
              const days = expiration === "1d" ? 1 : expiration === "7d" ? 7 : 30;
              expiresAt = addDays(new Date(), days).toISOString();
            } else if (expiration === "custom" && customExpiresAt) {
              expiresAt = new Date(customExpiresAt).toISOString();
            }

            await onSave({
              expiresAt,
              password: password || null,
              allowComments,
            });
            toast.success("Configurações atualizadas!");
            onOpenChange(false);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Erro ao atualizar");
          } finally {
            setIsLoading(false);
          }
        }} className="space-y-4">
          <div>
            <Label>Expiração</Label>
            <Select value={expiration} onValueChange={setExpiration}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione a expiração" />
              </SelectTrigger>
              <SelectContent>
                {EXPIRATION_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {expiration === "custom" && (
            <div>
              <Label>Data personalizada</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className="w-full justify-start text-left font-normal"
                    type="button"
                  >
                    <CalendarIcon className="h-4 w-4 mr-2" />
                    {customExpiresAt ? formatDateOnly(customExpiresAt) : "Selecione uma data"}
                    <ChevronDown className="ml-auto h-4 w-4 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={customExpiresAt ? parseISO(customExpiresAt) : undefined}
                    onSelect={(date) => date && setCustomExpiresAt(date.toISOString())}
                    initialFocus
                    fromDate={new Date()}
                  />
                </PopoverContent></Popover>
            </div>
          )}

          <div>
            <Label className="flex items-center gap-2">
              <Input
                type={showPassword ? "text" : "password"}
                placeholder={share.password ? "Alterar senha (deixe em branco para manter)" : "Nova senha (opcional)"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowPassword(!showPassword)}
                className="h-8"
              >
                {showPassword ? <Eye className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </Label>
            {share.password && (
              <p className="text-sm text-muted-foreground mt-1">
                Deixe em branco para manter a senha atual
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="editAllowComments"
              checked={allowComments}
              onCheckedChange={setAllowComments}
            />
            <Label htmlFor="editAllowComments" className="cursor-pointer">
              Permitir comentários
            </Label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Salvando...
                </>
              ) : (
                "Salvar alterações"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PublicAccessTab() {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="h-5 w-5" />
            Acesso Público a Links Compartilhados
          </CardTitle>
          <CardDescription>
            Entenda como funcionam os links de compartilhamento público do Brewfather Web Kitchen.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">Como funciona</h3>
            <ul className="space-y-2 text-sm text-muted-foreground list-disc list-inside">
              <li>Links públicos podem ser acessados por qualquer pessoa com o link, sem necessidade de login</li>
              <li>O criador pode opcionalmente proteger o link com senha</li>
              <li>Links podem ter data de expiração configurável (1 dia, 7 dias, 30 dias, personalizada ou nunca)</li>
              <li>O criador pode permitir ou não comentários nos links compartilhados</li>
              <li>Todos os acessos são registrados (contador de visualizações)</li>
              <li>Links podem ser revogados a qualquer momento pelo criador</li>
            </ul>
          </div>

          <Separator />

          <div className="space-y-4">
            <h3 className="text-lg font-semibold">Exemplos de uso</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <Card variant="outline">
                <CardContent className="space-y-2">
                  <p className="font-medium">Compartilhar receita com amigo</p>
                  <p className="text-sm text-muted-foreground">
                    Envie o link da sua receita para um amigo testar. Ele verá todos os ingredientes,
                    passos de mostura, fermentação e pode comentar com sugestões.
                  </p>
                </CardContent>
              </Card>
              <Card variant="outline">
                <CardContent className="space-y-2">
                  <p className="font-medium">Documentar brassagem pública</p>
                  <p className="text-sm text-muted-foreground">
                    Compartilhe o lote concluído com a comunidade. Outros cervejeiros podem ver
                    OG/FG medidos, medições de fermentação e deixar feedback.
                  </p>
                </CardContent>
              </Card>
              <Card variant="outline">
                <CardContent className="space-y-2">
                  <p className="font-medium">Colaboração em receita</p>
                  <p className="text-sm text-muted-foreground">
                    Crie um link com comentários habilitados para receber sugestões de ajustes
                    na receita antes de produzir o lote final.
                  </p>
                </CardContent>
              </Card>
              <Card variant="outline">
                <CardContent className="space-y-2">
                  <p className="font-medium">Acesso temporário com senha</p>
                  <p className="text-sm text-muted-foreground">
                    Proteja com senha e defina expiração de 7 dias para compartilhar
                    com um grupo restrito por tempo limitado.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>

          <Separator />

          <div className="text-center">
            <Button variant="outline" asChild>
              <a href="/docs/sharing" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4 mr-2" />
                Ver documentação completa
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function SharingPage() {
  const navigate = useNavigate();
  const [shares, setShares] = useState<ShareLink[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterType, setFilterType] = useState<ShareFilterType>("all");
  const [filterStatus, setFilterStatus] = useState<ShareFilterStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"my-links" | "create" | "public">("my-links");
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingShare, setEditingShare] = useState<ShareLink | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [commentsShare, setCommentsShare] = useState<ShareLink | null>(null);
  const [commentsDialogOpen, setCommentsDialogOpen] = useState(false);
  const [comments, setComments] = useState<ShareComment[]>([]);
  const [revokingShare, setRevokingShare] = useState<ShareLink | null>(null);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);
  const [recipes] = useRecipes();
  const [batches] = useBatches();

  const loadShares = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await apiClient.listShareLinks({
        type: filterType === "all" ? undefined : filterType,
        status: filterStatus === "all" ? undefined : filterStatus,
        limit: 100,
      });
      setShares(result.data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao carregar links");
    } finally {
      setIsLoading(false);
    }
  }, [filterType, filterStatus]);

  const handleCopyLink = (share: ShareLink) => {
    const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${baseUrl}/share/${share.type}/${share.token}`;
    navigator.clipboard.writeText(url);
    toast.success("Link copiado para a área de transferência!");
  };

  const handleViewComments = async (share: ShareLink) => {
    setCommentsShare(share);
    try {
      const data = await apiClient.listShareComments(share.id);
      setComments(data);
      setCommentsDialogOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao carregar comentários");
    }
  };

  const handleAddComment = async (text: string) => {
    if (!commentsShare) return;
    await apiClient.addShareComment(commentsShare.id, text);
    const data = await apiClient.listShareComments(commentsShare.id);
    setComments(data);
  };

  const handleRevoke = async (share: ShareLink) => {
    setRevokingShare(share);
    setRevokeDialogOpen(true);
  };

  const confirmRevoke = async () => {
    if (!revokingShare) return;
    try {
      await apiClient.revokeShareLink(revokingShare.id);
      toast.success("Link revogado com sucesso!");
      loadShares();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao revogar link");
    } finally {
      setRevokeDialogOpen(false);
      setRevokingShare(null);
    }
  };

  const handleEdit = (share: ShareLink) => {
    setEditingShare(share);
    setEditDialogOpen(true);
  };

  const handleSaveEdit = async (data: { expiresAt?: string; password?: string | null; allowComments?: boolean }) => {
    if (!editingShare) return;
    await apiClient.updateShareLink(editingShare.id, data);
    loadShares();
  };

  const handleCreateSuccess = () => {
    loadShares();
    setActiveTab("my-links");
  };

  const filteredShares = useMemo(() => {
    return shares.filter((share) => {
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        if (!share.targetTitle.toLowerCase().includes(query) &&
            !share.token.toLowerCase().includes(query)) {
          return false;
        }
      }
      return true;
    });
  }, [shares, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Compartilhamento</h1>
        <SectionInfoButton sectionId="sharing" />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setCreateDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />Criar Link
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="my-links">Meus Links</TabsTrigger>
          <TabsTrigger value="create">Criar Link</TabsTrigger>
          <TabsTrigger value="public">Acesso Público</TabsTrigger>
        </TabsList>

        <TabsContent value="my-links">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <div className="relative min-w-48 flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="Buscar por título ou token..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <Select value={filterType} onValueChange={setFilterType}>
                <SelectTrigger className="w-[160px]">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="recipe">Receitas</SelectItem>
                  <SelectItem value="batch">Lotes</SelectItem>
                </SelectContent></Select>

              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-[160px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="active">Ativos</SelectItem>
                  <SelectItem value="expired">Expirados</SelectItem>
                </SelectContent></Select>
            </div>

            {isLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : filteredShares.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Share2 className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>Nenhum link de compartilhamento encontrado.</p>
                <Button variant="outline" className="mt-2" onClick={() => setCreateDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />Criar primeiro link
                </Button>
              </div>
            ) : (
              <div className="rounded-md border border-border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Título</TableHead>
                      <TableHead>Token</TableHead>
                      <TableHead>Criado em</TableHead>
                      <TableHead>Expira em</TableHead>
                      <TableHead className="text-center">Visualizações</TableHead>
                      <TableHead>Senha</TableHead>
                      <TableHead className="text-center">Comentários</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-12">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredShares.map((share) => (
                      <ShareLinkRow
                        key={share.id}
                        share={share}
                        onCopy={() => handleCopyLink(share)}
                        onEdit={() => handleEdit(share)}
                        onRevoke={() => handleRevoke(share)}
                        onViewComments={() => handleViewComments(share)}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="create">
          <CreateShareDialog
            open={createDialogOpen}
            onOpenChange={setCreateDialogOpen}
            recipes={recipes}
            batches={batches}
            onSuccess={handleCreateSuccess}
          />
          <div className="text-center py-12 text-muted-foreground">
            <Share2 className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-medium mb-2">Criar novo link de compartilhamento</h3>
            <p className="max-w-md mx-auto mb-6">
              Compartilhe suas receitas ou lotes com outros cervejeiros. Configure expiração,
              senha opcional e permita comentários.
            </p>
            <Button onClick={() => setCreateDialogOpen(true)} size="lg">
              <Plus className="h-4 w-4 mr-2" />Criar Link
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="public">
          <PublicAccessTab />
        </TabsContent>
      </Tabs>

      {editingShare && editDialogOpen && (
        <EditShareDialog
          open={editDialogOpen}
          onOpenChange={setEditDialogOpen}
          share={editingShare}
          onSave={handleSaveEdit}
        />
      )}

      {commentsShare && commentsDialogOpen && (
        <CommentsDialog
          open={commentsDialogOpen}
          onOpenChange={setCommentsDialogOpen}
          share={commentsShare}
          comments={comments}
          onAddComment={handleAddComment}
        />
      )}

      {revokingShare && revokeDialogOpen && (
        <AlertDialog open={revokeDialogOpen} onOpenChange={setRevokeDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Revogar link de compartilhamento</AlertDialogTitle>
              <AlertDialogDescription>
                Tem certeza que deseja revogar o link para <strong>{revokingShare.targetTitle}</strong>?
                Esta ação não pode ser desfeita. O link deixará de funcionar imediatamente.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={confirmRevoke}>Revogar</AlertDialogAction>
            </AlertDialogFooter></AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
