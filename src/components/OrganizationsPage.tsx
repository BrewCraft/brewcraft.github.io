import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SectionInfoButton } from "@/components/SectionInfoButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Toaster } from "@/components/ui/sonner";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Plus,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Send,
  Shield,
  Eye,
  EyeOff,
  Key,
  RotateCcw,
  Trash,
  Search,
  Filter,
  MoreHorizontal,
  Menu,
  X,
  Link2,
  Link2Off,
  Zap,
  Database,
  Activity,
  Clock,
  Wifi,
  WifiOff,
  Globe,
  Crown,
  User,
  UserCheck,
  UserMinus,
  UserPlus,
  Mail,
  Crown as CrownIcon,
  Shield as ShieldIcon,
  Users,
  Settings,
  LogOut,
  ArrowRight,
  Check,
  X as XIcon,
  Bell,
  BellOff,
} from "lucide-react";
import { toast } from "sonner";
import {
  apiClient,
  type Organization,
  type OrganizationMember,
  type OrganizationInvitation,
  type OrganizationRole,
  type CreateOrganizationRequest,
  type UpdateOrganizationRequest,
  type InviteMemberRequest,
  type UpdateMemberRoleRequest,
  type PaginatedResponse,
  getRoleBadgeConfig,
} from "@/lib/api-client";
import { useSettings } from "@/lib/settings";

function formatDate(value: string | undefined, locale: string) {
  if (!value) return "Nunca";
  const date = new Date(value);
  return date.toLocaleString(locale);
}

function formatRelativeTime(value: string | undefined, locale: string) {
  if (!value) return "Nunca";
  const date = new Date(value);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "Agora mesmo";
  if (diffMins < 60) return `Há ${diffMins} min`;
  if (diffHours < 24) return `Há ${diffHours}h`;
  if (diffDays < 7) return `Há ${diffDays}d`;
  return date.toLocaleDateString(locale);
}

function getRoleIcon(role: OrganizationRole) {
  switch (role) {
    case "owner": return Crown;
    case "admin": return Shield;
    case "member": return User;
    case "viewer": return Eye;
  }
}

function getRoleConfig(role: OrganizationRole, t: (pt: string, en: string) => string) {
  switch (role) {
    case "owner": return { label: t("Owner", "Owner"), icon: Crown };
    case "admin": return { label: t("Admin", "Admin"), icon: Shield };
    case "member": return { label: t("Membro", "Member"), icon: User };
    case "viewer": return { label: t("Visualizador", "Viewer"), icon: Eye };
  }
}

function getRoleBadge(role: OrganizationRole, t: (pt: string, en: string) => string) {
  const config = getRoleBadgeConfig(role);
  const Icon = getRoleIcon(role);
  return (
    <Badge variant={config.variant} className={`gap-1 ${config.color}`}>
      <Icon className="h-3 w-3" />
      {config.label}
    </Badge>
  );
}

export default function OrganizationsPage() {
  const [settings] = useSettings();
  const locale = settings.language || "pt-BR";
  const isEnglish = locale.startsWith("en");
  const t = (pt: string, en: string) => (isEnglish ? en : pt);

  const [activeTab, setActiveTab] = useState<"mine" | "create" | "invitations">("mine");

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [totalOrgs, setTotalOrgs] = useState(0);

  const [selectedOrg, setSelectedOrg] = useState<Organization | null>(null);
  const [orgMembers, setOrgMembers] = useState<OrganizationMember[]>([]);
  const [orgInvitations, setOrgInvitations] = useState<OrganizationInvitation[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [manageDialogOpen, setManageDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [deleteOrgDialogOpen, setDeleteOrgDialogOpen] = useState(false);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [inviteFormError, setInviteFormError] = useState<string | null>(null);

  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");

  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrganizationRole>("member");

  const [transferTargetId, setTransferTargetId] = useState("");
  const [pendingInvitations, setPendingInvitations] = useState<OrganizationInvitation[]>([]);

  useEffect(() => {
    loadOrganizations();
    loadPendingInvitations();
  }, []);

  const loadOrganizations = useCallback(async () => {
    setIsLoading(true);
    setPageError(null);
    try {
      const response = await apiClient.listOrganizations();
      setOrganizations(response.data);
      setTotalOrgs(response.meta.total);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : t("Erro ao carregar organizações", "Failed to load organizations"));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  const loadPendingInvitations = useCallback(async () => {
    try {
      const invitations = await apiClient.listPendingInvitations();
      setPendingInvitations(invitations);
    } catch (err) {
      console.error("Failed to load pending invitations:", err);
    }
  }, []);

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    loadOrganizations();
    loadPendingInvitations();
    window.setTimeout(() => setIsRefreshing(false), 180);
  }, [loadOrganizations, loadPendingInvitations]);

  const openCreateOrg = useCallback(() => {
    setFormError(null);
    setCreateName("");
    setCreateDescription("");
    setCreateDialogOpen(true);
  }, []);

  const handleCreateOrg = useCallback(async () => {
    if (!createName.trim()) {
      setFormError(t("Informe um nome para a organização", "Provide a name for the organization"));
      return;
    }
    try {
      const data: CreateOrganizationRequest = {
        name: createName.trim(),
        description: createDescription.trim() || undefined,
      };
      const org = await apiClient.createOrganization(data);
      toast.success(t("Organização criada com sucesso", "Organization created successfully"));
      setCreateDialogOpen(false);
      await loadOrganizations();
      setSelectedOrg(org);
      await loadOrgDetails(org.id);
      setManageDialogOpen(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("Erro ao criar organização", "Error creating organization"));
    }
  }, [createName, createDescription, t, loadOrganizations]);

  const openManageOrg = useCallback(async (org: Organization) => {
    setSelectedOrg(org);
    setManageDialogOpen(true);
    await loadOrgDetails(org.id);
  }, []);

  const loadOrgDetails = useCallback(async (orgId: string) => {
    setMembersLoading(true);
    try {
      const org = await apiClient.getOrganization(orgId);
      setOrgMembers(org.members || []);
    } catch (err) {
      toast.error(t("Erro ao carregar detalhes da organização", "Failed to load organization details"));
    } finally {
      setMembersLoading(false);
    }
  }, [t]);

  const openSettingsOrg = useCallback((org: Organization) => {
    setSelectedOrg(org);
    setEditName(org.name);
    setEditDescription(org.description || "");
    setSettingsDialogOpen(true);
  }, []);

  const openInviteMember = useCallback(() => {
    setInviteFormError(null);
    setInviteEmail("");
    setInviteRole("member");
    setInviteDialogOpen(true);
  }, []);

  const handleInviteMember = useCallback(async () => {
    if (!selectedOrg) return;
    if (!inviteEmail.trim()) {
      setInviteFormError(t("Informe o e-mail do convidado", "Provide guest email"));
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(inviteEmail.trim())) {
      setInviteFormError(t("E-mail inválido", "Invalid email"));
      return;
    }
    try {
      const data: InviteMemberRequest = {
        email: inviteEmail.trim(),
        role: inviteRole,
      };
      await apiClient.inviteMember(selectedOrg.id, data);
      toast.success(t("Convite enviado com sucesso", "Invitation sent successfully"));
      setInviteDialogOpen(false);
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      setInviteFormError(err instanceof Error ? err.message : t("Erro ao convidar membro", "Error inviting member"));
    }
  }, [selectedOrg, inviteEmail, inviteRole, t, loadOrgDetails]);

  const handleUpdateMemberRole = useCallback(async (member: OrganizationMember, newRole: OrganizationRole) => {
    if (!selectedOrg) return;
    try {
      const data: UpdateMemberRoleRequest = { role: newRole };
      await apiClient.updateMemberRole(selectedOrg.id, member.userId, data);
      toast.success(t("Papel atualizado", "Role updated"));
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao atualizar papel", "Error updating role"));
    }
  }, [selectedOrg, t, loadOrgDetails]);

  const handleRemoveMember = useCallback(async (member: OrganizationMember) => {
    if (!selectedOrg) return;
    if (!window.confirm(t(`Remover ${member.name || member.email} da organização?`, `Remove ${member.name || member.email} from organization?`))) return;
    try {
      await apiClient.removeMember(selectedOrg.id, member.userId);
      toast.success(t("Membro removido", "Member removed"));
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao remover membro", "Error removing member"));
    }
  }, [selectedOrg, t, loadOrgDetails]);

  const handleResendInvitation = useCallback(async (member: OrganizationMember) => {
    if (!selectedOrg) return;
    try {
      await apiClient.resendInvitation(selectedOrg.id, member.userId);
      toast.success(t("Convite reenviado", "Invitation resent"));
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao reenviar convite", "Error resending invitation"));
    }
  }, [selectedOrg, t, loadOrgDetails]);

  const handleCancelInvitation = useCallback(async (member: OrganizationMember) => {
    if (!selectedOrg) return;
    if (!window.confirm(t("Cancelar este convite?", "Cancel this invitation?"))) return;
    try {
      await apiClient.cancelInvitation(selectedOrg.id, member.userId);
      toast.success(t("Convite cancelado", "Invitation cancelled"));
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao cancelar convite", "Error cancelling invitation"));
    }
  }, [selectedOrg, t, loadOrgDetails]);

  const handleUpdateOrgSettings = useCallback(async () => {
    if (!selectedOrg) return;
    try {
      const data: UpdateOrganizationRequest = {
        name: editName.trim() || undefined,
        description: editDescription.trim() || undefined,
      };
      await apiClient.updateOrganization(selectedOrg.id, data);
      toast.success(t("Configurações atualizadas", "Settings updated"));
      setSettingsDialogOpen(false);
      await loadOrganizations();
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao atualizar organização", "Error updating organization"));
    }
  }, [selectedOrg, editName, editDescription, t, loadOrganizations, loadOrgDetails]);

  const openDeleteOrg = useCallback((org: Organization) => {
    setSelectedOrg(org);
    setDeleteOrgDialogOpen(true);
  }, []);

  const confirmDeleteOrg = useCallback(async () => {
    if (!selectedOrg) return;
    try {
      await apiClient.deleteOrganization(selectedOrg.id);
      toast.success(t("Organização excluída", "Organization deleted"));
      setDeleteOrgDialogOpen(false);
      setSelectedOrg(null);
      await loadOrganizations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao excluir organização", "Error deleting organization"));
    }
  }, [selectedOrg, t, loadOrganizations]);

  const openTransferOwnership = useCallback(() => {
    setTransferTargetId("");
    setTransferDialogOpen(true);
  }, []);

  const confirmTransferOwnership = useCallback(async () => {
    if (!selectedOrg || !transferTargetId) return;
    try {
      await apiClient.transferOwnership(selectedOrg.id, transferTargetId);
      toast.success(t("Propriedade transferida", "Ownership transferred"));
      setTransferDialogOpen(false);
      await loadOrgDetails(selectedOrg.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao transferir propriedade", "Error transferring ownership"));
    }
  }, [selectedOrg, transferTargetId, t, loadOrgDetails]);

  const handleAcceptInvitation = useCallback(async (invitation: OrganizationInvitation) => {
    try {
      await apiClient.acceptInvitation(invitation.organizationId);
      toast.success(t("Convite aceito", "Invitation accepted"));
      await loadPendingInvitations();
      await loadOrganizations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao aceitar convite", "Error accepting invitation"));
    }
  }, [t, loadPendingInvitations, loadOrganizations]);

  const handleDeclineInvitation = useCallback(async (invitation: OrganizationInvitation) => {
    if (!window.confirm(t("Recusar este convite?", "Decline this invitation?"))) return;
    try {
      await apiClient.declineInvitation(invitation.organizationId);
      toast.success(t("Convite recusado", "Invitation declined"));
      await loadPendingInvitations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Erro ao recusar convite", "Error declining invitation"));
    }
  }, [t, loadPendingInvitations]);

  const currentUserOrgRole = useMemo(() => {
    if (!selectedOrg) return null;
    return selectedOrg.userRole || null;
  }, [selectedOrg]);

  const isOwner = currentUserOrgRole === "owner";
  const isAdmin = currentUserOrgRole === "owner" || currentUserOrgRole === "admin";

  const filteredOrganizations = useMemo(() => organizations, [organizations]);

  const availableTransferTargets = useMemo(() => {
    if (!selectedOrg) return [];
    return orgMembers.filter(m => m.userId !== selectedOrg!.ownerId && m.status === "active");
  }, [selectedOrg, orgMembers]);

  return (
    <div className="space-y-6 pb-12 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{t("Organizações", "Organizations")}</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">{t("Gerenciamento de Organizações", "Organization Management")}</h1>
        </div>
        <SectionInfoButton sectionId="organizations" />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleRefresh} disabled={isRefreshing || isLoading}>
            {isRefreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            {t("Atualizar", "Refresh")}
          </Button>
          <Button onClick={openCreateOrg} className="bg-gradient-primary text-primary-foreground shadow-brew">
            <Plus className="h-4 w-4 mr-2" />{t("Nova Organização", "New Organization")}
          </Button>
        </div>
      </div>

      {pageError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("Erro nas Organizações", "Organizations Error")}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{pageError}</span>
            <Button size="sm" variant="outline" onClick={() => setPageError(null)}>
              {t("Fechar", "Close")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="mine">
            <Users className="h-4 w-4 mr-2" />
            {t("Minhas Organizações", "My Organizations")} <Badge variant="secondary">{totalOrgs}</Badge>
          </TabsTrigger>
          <TabsTrigger value="create">
            <Plus className="h-4 w-4 mr-2" />
            {t("Criar Nova", "Create New")}
          </TabsTrigger>
          <TabsTrigger value="invitations">
            <Mail className="h-4 w-4 mr-2" />
            {t("Convites Pendentes", "Pending Invitations")} <Badge variant="secondary">{pendingInvitations.length}</Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mine" className="space-y-4">
          {isLoading ? (
            <div className="p-6">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full mb-4" />
              ))}
            </div>
          ) : filteredOrganizations.length === 0 ? (
            <Card className="shadow-card">
              <CardContent className="py-12 text-center space-y-3">
                <Users className="h-10 w-10 mx-auto text-muted-foreground/60" />
                <div className="space-y-1">
                  <p className="font-medium text-foreground">{t("Nenhuma organização", "No organizations")}</p>
                  <p className="text-sm text-muted-foreground max-w-lg mx-auto">
                    {t(
                      "Crie uma organização para colaborar com outros cervejeiros, compartilhar receitas, lotes e inventário.",
                      "Create an organization to collaborate with other brewers, share recipes, batches, and inventory."
                    )}
                  </p>
                </div>
                <Button variant="outline" onClick={openCreateOrg}>
                  <Plus className="h-4 w-4 mr-2" />{t("Criar primeira organização", "Create first organization")}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card className="shadow-card">
              <CardContent className="p-0">
                <ScrollArea className="max-h-[600px]">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead>{t("Nome", "Name")}</TableHead>
                        <TableHead className="w-64">{t("Descrição", "Description")}</TableHead>
                        <TableHead className="w-40">{t("Seu Papel", "Your Role")}</TableHead>
                        <TableHead className="w-32">{t("Membros", "Members")}</TableHead>
                        <TableHead className="w-48">{t("Criado em", "Created at")}</TableHead>
                        <TableHead className="w-72">{t("Ações", "Actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredOrganizations.map((org) => (
                        <TableRow key={org.id} className="cursor-pointer hover:bg-muted/50">
                          <TableCell className="font-medium truncate max-w-xs">{org.name}</TableCell>
                          <TableCell className="text-sm text-muted-foreground truncate max-w-[200px]">
                            {org.description || t("Sem descrição", "No description")}
                          </TableCell>
                          <TableCell>
                            {org.userRole && getRoleBadge(org.userRole, t)}
                          </TableCell>
                          <TableCell className="font-mono text-sm">
                            {org.memberCount ?? 0}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground font-mono">
                            {formatRelativeTime(org.createdAt, locale)}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <Button variant="ghost" size="icon" onClick={() => openManageOrg(org)} aria-label={t("Gerenciar Membros", "Manage Members")}>
                                <Users className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => openSettingsOrg(org)} aria-label={t("Configurações", "Settings")}>
                                <Settings className="h-3.5 w-3.5" />
                              </Button>
                              {isOwner && (
                                <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={() => openDeleteOrg(org)} aria-label={t("Excluir", "Delete")}>
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {!isOwner && (
                                <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" onClick={() => {
                                  if (window.confirm(t(`Sair da organização "${org.name}"?`, `Leave organization "${org.name}"?`))) {
                                    handleRemoveMember({ ...org, userId: "current", email: "", name: "", role: org.userRole!, status: "active", organizationId: org.id, invitedBy: "", invitedAt: "", createdAt: "", updatedAt: "" });
                                  }
                                }} aria-label={t("Sair", "Leave")}>
                                  <LogOut className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="create" className="space-y-4">
          <Card className="shadow-card max-w-2xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-primary" />
                {t("Criar Nova Organização", "Create New Organization")}
              </CardTitle>
              <CardDescription>{t("Configure sua nova organização para começar a colaborar.", "Configure your new organization to start collaborating.")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {formError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label>{t("Nome", "Name")} <span className="text-destructive">*</span></Label>
                <Input
                  value={createName}
                  onChange={(e) => { setCreateName(e.target.value); setFormError(null); }}
                  placeholder={t("Ex: Cervejaria da Família", "Ex: Family Brewery")}
                  maxLength={200}
                />
              </div>

              <div className="space-y-1.5">
                <Label>{t("Descrição", "Description")}</Label>
                <textarea
                  value={createDescription}
                  onChange={(e) => setCreateDescription(e.target.value)}
                  placeholder={t("Descreva o propósito da organização...", "Describe the organization purpose...")}
                  className="w-full min-h-[100px] p-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring text-sm resize-y"
                  maxLength={1000}
                />
                <p className="text-xs text-muted-foreground">{createDescription.length}/1000</p>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t">
                <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
                <Button onClick={handleCreateOrg} className="bg-gradient-primary text-primary-foreground shadow-brew">
                  <Plus className="h-4 w-4 mr-2" />{t("Criar Organização", "Create Organization")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="invitations" className="space-y-4">
          {pendingInvitations.length === 0 ? (
            <Card className="shadow-card">
              <CardContent className="py-12 text-center space-y-3">
                <Mail className="h-10 w-10 mx-auto text-muted-foreground/60" />
                <div className="space-y-1">
                  <p className="font-medium text-foreground">{t("Nenhum convite pendente", "No pending invitations")}</p>
                  <p className="text-sm text-muted-foreground max-w-lg mx-auto">
                    {t("Convites para organizações aparecerão aqui.", "Organization invitations will appear here.")}
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="shadow-card">
              <CardContent className="p-0">
                <ScrollArea className="max-h-[600px]">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead>{t("Organização", "Organization")}</TableHead>
                        <TableHead className="w-48">{t("Convidado por", "Invited by")}</TableHead>
                        <TableHead className="w-40">{t("Papel Oferecido", "Offered Role")}</TableHead>
                        <TableHead className="w-48">{t("Data do Convite", "Invitation Date")}</TableHead>
                        <TableHead className="w-60">{t("Ações", "Actions")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pendingInvitations.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="font-medium">{inv.organizationName}</TableCell>
                          <TableCell className="text-sm text-muted-foreground">{inv.invitedByName}</TableCell>
                          <TableCell>{getRoleBadge(inv.role, t)}</TableCell>
                          <TableCell className="text-xs text-muted-foreground font-mono">{formatRelativeTime(inv.invitedAt, locale)}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Button size="sm" onClick={() => handleAcceptInvitation(inv)} className="bg-emerald-600 hover:bg-emerald-700 text-emerald-foreground">
                                <Check className="h-3.5 w-3.5 mr-1.5" />{t("Aceitar", "Accept")}
                              </Button>
                              <Button size="sm" variant="outline" className="text-destructive border-destructive hover:bg-destructive/10" onClick={() => handleDeclineInvitation(inv)}>
                                <XIcon className="h-3.5 w-3.5 mr-1.5" />{t("Recusar", "Decline")}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" />
              {t("Criar Nova Organização", "Create New Organization")}
            </DialogTitle>
            <DialogDescription>{t("Configure sua nova organização para começar a colaborar.", "Configure your new organization to start collaborating.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {formError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label>{t("Nome", "Name")} <span className="text-destructive">*</span></Label>
              <Input
                value={createName}
                onChange={(e) => { setCreateName(e.target.value); setFormError(null); }}
                placeholder={t("Ex: Cervejaria da Família", "Ex: Family Brewery")}
                maxLength={200}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label>{t("Descrição", "Description")}</Label>
              <textarea
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder={t("Descreva o propósito da organização...", "Describe the organization purpose...")}
                className="w-full min-h-[100px] p-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring text-sm resize-y"
                maxLength={1000}
              />
              <p className="text-xs text-muted-foreground">{createDescription.length}/1000</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
            <Button onClick={handleCreateOrg} className="bg-gradient-primary text-primary-foreground shadow-brew">
              <Plus className="h-4 w-4 mr-2" />{t("Criar", "Create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={manageDialogOpen} onOpenChange={(open) => { if (!open) { setManageDialogOpen(false); setSelectedOrg(null); }}}
        className="sm:max-w-4xl max-h-[90vh]">
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          {selectedOrg && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-primary" />
                  {selectedOrg.name}
                </DialogTitle>
                <DialogDescription className="flex items-center gap-2 text-sm">
                  {selectedOrg.userRole && getRoleBadge(selectedOrg.userRole, t)}
                  <span className="text-muted-foreground">{selectedOrg.description || t("Sem descrição", "No description")}</span>
                </DialogDescription>
              </DialogHeader>

              <Tabs defaultValue="members" className="space-y-4">
                <TabsList className="flex-wrap h-auto">
                  <TabsTrigger value="members">
                    <Users className="h-4 w-4 mr-2" />
                    {t("Membros", "Members")} <Badge variant="secondary">{orgMembers.length}</Badge>
                  </TabsTrigger>
                  <TabsTrigger value="pending">
                    <Clock className="h-4 w-4 mr-2" />
                    {t("Convites Pendentes", "Pending Invites")} <Badge variant="outline">{orgMembers.filter(m => m.status === "pending").length}</Badge>
                  </TabsTrigger>
                  {isOwner && (
                    <TabsTrigger value="settings">
                      <Settings className="h-4 w-4 mr-2" />
                      {t("Configurações", "Settings")}
                    </TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="members" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={openInviteMember} disabled={!isAdmin}>
                        <UserPlus className="h-4 w-4 mr-2" />{t("Convidar Membro", "Invite Member")}
                      </Button>
                    </div>
                  </div>

                  {membersLoading ? (
                    <div className="space-y-3">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <Skeleton key={i} className="h-12 w-full" />
                      ))}
                    </div>
                  ) : orgMembers.filter(m => m.status === "active").length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <Users className="h-10 w-10 mx-auto text-muted-foreground/60" />
                      <p className="font-medium text-foreground">{t("Nenhum membro ativo", "No active members")}</p>
                    </div>
                  ) : (
                    <ScrollArea className="max-h-[400px]">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/50">
                            <TableHead>{t("Nome / Email", "Name / Email")}</TableHead>
                            <TableHead className="w-48">{t("Papel", "Role")}</TableHead>
                            <TableHead className="w-32">{t("Status", "Status")}</TableHead>
                            <TableHead className="w-72">{t("Ações", "Actions")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {orgMembers.filter(m => m.status === "active").map((member) => {
                            const isCurrentUser = member.userId === "current" || member.email === settings.userEmail;
                            const canModify = isOwner || (isAdmin && member.role !== "owner" && member.role !== "admin");
                            const canRemove = isOwner || (isAdmin && member.role !== "owner" && member.role !== "admin");
                            return (
                              <TableRow key={member.id}>
                                <TableCell className="font-medium flex items-center gap-2">
                                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium text-sm">
                                    {(member.name || member.email).charAt(0).toUpperCase()}
                                  </div>
                                  <div>
                                    <div>{member.name || member.email}</div>
                                    <div className="text-xs text-muted-foreground font-mono">{member.email}</div>
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <Select
                                    value={member.role}
                                    onValueChange={(v) => canModify && handleUpdateMemberRole(member, v as OrganizationRole)}
                                    disabled={!canModify || isCurrentUser}
                                  >
                                    <SelectTrigger className="w-[160px]">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="owner">{t("Owner (Coroa)", "Owner (Crown)")}</SelectItem>
                                      <SelectItem value="admin">{t("Admin (Escudo)", "Admin (Shield)")}</SelectItem>
                                      <SelectItem value="member">{t("Membro (Usuário)", "Member (User)")}</SelectItem>
                                      <SelectItem value="viewer">{t("Visualizador (Olho)", "Viewer (Eye)")}</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </TableCell>
                                <TableCell>
                                  <Badge variant={member.status === "active" ? "default" : "outline"}>{t(member.status === "active" ? "Ativo" : "Pendente", member.status === "active" ? "Active" : "Pending")}</Badge>
                                </TableCell>
                                <TableCell>
                                  <div className="flex items-center gap-1.5">
                                    {canRemove && !isCurrentUser && (
                                      <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={() => handleRemoveMember(member)} aria-label={t("Remover", "Remove")}>
                                        <UserMinus className="h-3.5 w-3.5" />
                                      </Button>
                                    )}
                                    {member.status === "pending" && (
                                      <>
                                        <Button variant="ghost" size="icon" onClick={() => handleResendInvitation(member)} aria-label={t("Reenviar", "Resend")}>
                                          <RotateCcw className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={() => handleCancelInvitation(member)} aria-label={t("Cancelar", "Cancel")}>
                                          <XIcon className="h-3.5 w-3.5" />
                                        </Button>
                                      </>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </ScrollArea>
                  )}
                </TabsContent>

                <TabsContent value="pending" className="space-y-4">
                  {orgMembers.filter(m => m.status === "pending").length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <Clock className="h-10 w-10 mx-auto text-muted-foreground/60" />
                      <p className="font-medium text-foreground">{t("Nenhum convite pendente", "No pending invitations")}</p>
                    </div>
                  ) : (
                    <ScrollArea className="max-h-[400px]">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/50">
                            <TableHead>{t("Email", "Email")}</TableHead>
                            <TableHead className="w-48">{t("Papel", "Role")}</TableHead>
                            <TableHead className="w-48">{t("Convidado em", "Invited at")}</TableHead>
                            <TableHead className="w-72">{t("Ações", "Actions")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {orgMembers.filter(m => m.status === "pending").map((member) => (
                            <TableRow key={member.id}>
                              <TableCell className="font-mono text-sm">{member.email}</TableCell>
                              <TableCell>{getRoleBadge(member.role, t)}</TableCell>
                              <TableCell className="text-xs text-muted-foreground font-mono">{formatRelativeTime(member.invitedAt, locale)}</TableCell>
                              <TableCell>
                                <div className="flex items-center gap-1.5">
                                  <Button variant="ghost" size="icon" onClick={() => handleResendInvitation(member)} aria-label={t("Reenviar", "Resend")}>
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" onClick={() => handleCancelInvitation(member)} aria-label={t("Cancelar", "Cancel")}>
                                    <XIcon className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </ScrollArea>
                  )}
                </TabsContent>

                {isOwner && (
                  <TabsContent value="settings" className="space-y-4">
                    <div className="space-y-4 p-4 rounded-lg border border-border bg-muted/30">
                      <h4 className="font-medium flex items-center gap-2">
                        <Settings className="h-5 w-5 text-accent" />
                        {t("Informações da Organização", "Organization Info")}
                      </h4>
                      <div className="space-y-1.5">
                        <Label>{t("Nome", "Name")}</Label>
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          maxLength={200}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>{t("Descrição", "Description")}</Label>
                        <textarea
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          className="w-full min-h-[80px] p-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring text-sm resize-y"
                          maxLength={1000}
                        />
                      </div>
                    </div>

                    <Separator />

                    <div className="space-y-4 p-4 rounded-lg border border-amber-500/30 bg-amber-500/10">
                      <h4 className="font-medium flex items-center gap-2 text-amber-700 dark:text-amber-300">
                        <CrownIcon className="h-5 w-5" />
                        {t("Transferir Propriedade", "Transfer Ownership")}
                      </h4>
                      <p className="text-sm text-amber-700 dark:text-amber-300">
                        {t("Transfira a propriedade para outro membro. Esta ação é irreversível.", "Transfer ownership to another member. This action is irreversible.")}
                      </p>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <Select value={transferTargetId} onValueChange={setTransferTargetId}>
                          <SelectTrigger className="flex-1">
                            <SelectValue placeholder={t("Selecione o novo proprietário", "Select new owner")} />
                          </SelectTrigger>
                          <SelectContent>
                            {availableTransferTargets.map((member) => (
                              <SelectItem key={member.userId} value={member.userId}>
                                {member.name || member.email} ({getRoleConfig(member.role, t).label})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button onClick={openTransferOwnership} disabled={!transferTargetId}>
                          <ArrowRight className="h-4 w-4 mr-1.5" />{t("Transferir", "Transfer")}
                        </Button>
                      </div>
                    </div>

                    <Separator className="border-destructive/30" />

                    <div className="space-y-4 p-4 rounded-lg border border-destructive/30 bg-destructive/10">
                      <h4 className="font-medium flex items-center gap-2 text-destructive">
                        <Trash2 className="h-5 w-5" />
                        {t("Excluir Organização", "Delete Organization")}
                      </h4>
                      <p className="text-sm text-destructive">
                        {t("Excluir permanentemente esta organização e todos os seus dados. Esta ação não pode ser desfeita.", "Permanently delete this organization and all its data. This action cannot be undone.")}
                      </p>
                      <Button variant="destructive" onClick={openDeleteOrg}>
                        <Trash2 className="h-4 w-4 mr-2" />{t("Excluir Organização", "Delete Organization")}
                      </Button>
                    </div>
                  </TabsContent>
                )}
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={inviteDialogOpen} onOpenChange={setInviteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />
              {t("Convidar Membro", "Invite Member")}
            </DialogTitle>
            <DialogDescription>{t("Envie um convite para alguém se juntar à organização.", "Send an invitation for someone to join the organization.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {inviteFormError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{inviteFormError}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label>{t("Email", "Email")} <span className="text-destructive">*</span></Label>
              <Input
                type="email"
                value={inviteEmail}
                onChange={(e) => { setInviteEmail(e.target.value); setInviteFormError(null); }}
                placeholder={t("usuario@exemplo.com", "user@example.com")}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label>{t("Papel", "Role")}</Label>
              <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as OrganizationRole)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">{t("Admin (Escudo) - Gerencia membros e configurações", "Admin (Shield) - Manages members and settings")}</SelectItem>
                  <SelectItem value="member">{t("Membro (Usuário) - Acesso completo aos recursos", "Member (User) - Full access to resources")}</SelectItem>
                  <SelectItem value="viewer">{t("Visualizador (Olho) - Acesso somente leitura", "Viewer (Eye) - Read-only access")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="text-xs text-muted-foreground space-y-1">
              <p><strong>{t("Papeis:", "Roles:")}</strong></p>
              <p>• <strong>{t("Admin", "Admin")}</strong>: {t("Pode gerenciar membros, convidar, alterar papéis e editar configurações", "Can manage members, invite, change roles, and edit settings")}</p>
              <p>• <strong>{t("Membro", "Member")}</strong>: {t("Acesso total a receitas, lotes, inventário da organização", "Full access to organization recipes, batches, inventory")}</p>
              <p>• <strong>{t("Visualizador", "Viewer")}</strong>: {t("Somente leitura - pode ver mas não editar", "Read-only - can view but not edit")}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
            <Button onClick={handleInviteMember} className="bg-gradient-primary text-primary-foreground shadow-brew">
              <Send className="h-4 w-4 mr-2" />{t("Enviar Convite", "Send Invitation")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={settingsDialogOpen} onOpenChange={setSettingsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5 text-primary" />
              {t("Configurações da Organização", "Organization Settings")}
            </DialogTitle>
            <DialogDescription>{t("Edite as informações básicas da organização.", "Edit basic organization information.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>{t("Nome", "Name")}</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("Descrição", "Description")}</Label>
              <textarea
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full min-h-[80px] p-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring text-sm resize-y"
                maxLength={1000}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
            <Button onClick={handleUpdateOrgSettings}>{t("Salvar", "Save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOrgDialogOpen} onOpenChange={setDeleteOrgDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              {t("Excluir Organização", "Delete Organization")}
            </DialogTitle>
            <DialogDescription>{t(`Tem certeza que deseja excluir a organização "${selectedOrg?.name}"? Esta ação não pode ser desfeita e todos os dados serão perdidos.`, `Are you sure you want to delete organization "${selectedOrg?.name}"? This action cannot be undone and all data will be lost.`)}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOrgDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
            <Button variant="destructive" onClick={confirmDeleteOrg}>{t("Excluir", "Delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={transferDialogOpen} onOpenChange={setTransferDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CrownIcon className="h-5 w-5 text-amber-600" />
              {t("Transferir Propriedade", "Transfer Ownership")}
            </DialogTitle>
            <DialogDescription>{t(`Transferir a propriedade de "${selectedOrg?.name}" para outro membro. Esta ação é irreversível.`, `Transfer ownership of "${selectedOrg?.name}" to another member. This action is irreversible.`)}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>{t("Novo Proprietário", "New Owner")}</Label>
              <Select value={transferTargetId} onValueChange={setTransferTargetId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Selecione o novo proprietário", "Select new owner")} />
                </SelectTrigger>
                <SelectContent>
                  {availableTransferTargets.map((member) => (
                    <SelectItem key={member.userId} value={member.userId}>
                      {member.name || member.email} ({getRoleConfig(member.role, t).label})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t("Apenas membros ativos podem se tornar proprietários.", "Only active members can become owners.")}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferDialogOpen(false)}>{t("Cancelar", "Cancel")}</Button>
            <Button variant="destructive" onClick={confirmTransferOwnership} disabled={!transferTargetId}>
              <ArrowRight className="h-4 w-4 mr-1.5" />{t("Transferir", "Transfer")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Toaster position="top-right" />
    </div>
  );
}
