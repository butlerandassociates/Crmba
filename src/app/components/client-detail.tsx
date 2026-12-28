import { useParams, Link, useSearchParams, useNavigate } from "react-router";
import { formatCurrency } from "@/app/utils/format";
import { calcPmCommission, calcSalesRepCommission, calcJobCommissionOwed, commissionPaidOut, commissionRemaining, resolveEffectiveCommissionRates, computeProjectedGP, computeProjectedFinancials, aggregateProjectCosts } from "@/app/utils/financials";
import { parseEmailList, invalidEmails } from "@/app/utils/client-emails";

// Revenue base for job-level GP / GP%: contract value minus sales tax (Jonathan, Oct 14 2026).
const gpRevenueOf = (d: any, project: any): number => computeProjectedFinancials(d, project).revenue;
import { supabase, staffAuthHeader } from "@/lib/supabase";
import { projectId, publicAnonKey } from "utils/supabase/info";
import { useState, useEffect, useRef } from "react";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { PaymentStatementExport } from "./payment-receipt-export";
import { useRealtimeRefetch } from "../hooks/useRealtimeRefetch";
import { PieChart, Pie, Cell, RadialBarChart, RadialBar, Tooltip as RechartsTooltip, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  DollarSign,
  Pencil,
  Calendar,
  FileText,
  FilePlus,
  ChevronDown,
  Send,
  FileSignature,
  CheckCircle2,
  Clock,
  XCircle,
  Loader2,
  Upload,
  StickyNote,
  TrendingUp,
  MoveRight,
  PhoneCall,
  ChevronLeft,
  ChevronRight,
  Eye,
  Trash2,
  X,
  History,
  Plus,
  Hammer,
  Package,
  ClipboardEdit,
  Archive,
  AlertCircle,
  Video,
  ExternalLink,
  CalendarCheck,
  CreditCard,
  ArrowRightLeft,
  Minus,
  ShoppingCart,
  Receipt,
  HardHat,
  FolderOpen,
  FileDown,
  MailX,
  PhoneMissed,
  ClipboardList,
  FileCheck2,
  FileX2,
  UserCheck,
  Info,
  Globe,
  Copy,
  RefreshCw,
  Check,
  Bell,
  BellOff,
  MessageSquareOff,
  GripVertical,
  Star,
} from "lucide-react";
import { Switch } from "./ui/switch";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { clientsAPI, photosAPI, projectsAPI, estimatesAPI, appointmentsAPI, leadSourcesAPI, notesAPI, activityLogAPI, pipelineStagesAPI, projectPaymentsAPI, receiptsAPI, productsAPI, notificationsAPI, fioAPI, usersAPI, commissionPaymentsAPI } from "../utils/api";
import { mileageTripsAPI } from "../api/mileage";
import { changeOrdersAPI } from "../api/change-orders";
import { usePermissions } from "../hooks/usePermissions";
import { MoveToSoldModal } from "./move-to-sold-modal";
import { MoveToActiveModal } from "./move-to-active-modal";
import { MoveToCompletedModal } from "./move-to-completed-modal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { EmailTemplatesDialog } from "./email-templates-dialog";
import { DocuSignDialog } from "./docusign-dialog";
import { AppointmentDialog } from "./appointment-dialog";
import { PurchaseOrdersSheet } from "./purchase-orders-sheet";
import { CostAttributionsSheet } from "./cost-attributions-sheet";
import { ClientPortalActivity } from "./client-portal-activity";
import { NotesFilesFeed } from "./notes-files-feed";
import { SitePhotosCard } from "./site-photos-card";
import { FileUploadDialog } from "./file-upload-dialog";
import { fileTypesAPI, FALLBACK_FILE_TYPES, type FileType } from "../api/file-types";
import { filesAPI } from "../api/files";
import { EmailOpenBadge, type EmailTrackingRow } from "./email-open-badge";
import { newTrackingId } from "../utils/email-tracking";
import { todayInBusinessZone } from "../utils/sales-tax-reminder";
import { FieldInstallationOrderModal } from "./field-installation-order-modal";
import { EditProjectDialog } from "./edit-project-dialog";
import { Progress } from "./ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { toast } from "sonner";
import { PageLoader, SkeletonList, SkeletonInfoCard } from "./ui/page-loader";
import { Skeleton } from "./ui/skeleton";
import { PortalPhases } from "./admin/portal-phases";
import { PortalFieldUpdates } from "./admin/portal-field-updates";

function formatApptTime(time: string): string {
  if (!time) return time;
  const [h, m] = time.split(":");
  const hour = parseInt(h, 10);
  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${m} ${period}`;
}

function parseApptDate(dateStr: string): Date {
  // Append local midnight to prevent UTC-offset day shift
  return new Date(dateStr.includes("T") ? dateStr : dateStr + "T00:00:00");
}

export function ClientDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { can, role } = usePermissions();
  const [client, setClient] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clientProjects, setClientProjects] = useState<any[]>([]);
  const [projectCommPayments, setProjectCommPayments] = useState<any[]>([]);
  const [clientProposals, setClientProposals] = useState<any[]>([]);
  const [clientCOs, setClientCOs] = useState<any[]>([]);
  const [proposalToDelete, setProposalToDelete] = useState<any>(null);
  const [deletingProposal, setDeletingProposal] = useState(false);
  const justMovedToSoldRef = useRef(false);
  const [soldModalOpen, setSoldModalOpen] = useState(false);
  const [activeModalOpen, setActiveModalOpen] = useState(false);
  const [completedModalOpen, setCompletedModalOpen] = useState(false);
  const [sellingGateOpen, setSellingGateOpen] = useState(false);
  const [scheduledGateOpen, setScheduledGateOpen] = useState(false);
  const [backwardConfirmOpen, setBackwardConfirmOpen] = useState(false);
  const [backwardTargetStatus, setBackwardTargetStatus] = useState("");
  const [backwardReason, setBackwardReason] = useState("");
  const [backwardReasonError, setBackwardReasonError] = useState(false);
  const [editClientOpen, setEditClientOpen] = useState(false);
  const [clientForm, setClientForm] = useState<any>({});
  const [savingClient, setSavingClient] = useState(false);
  const [editClientTouched, setEditClientTouched] = useState(false);
  const [clientAppointments, setClientAppointments] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [scopeOptions, setScopeOptions] = useState<any[]>([]);

  // 811 completion dialog
  const [call811Open, setCall811Open] = useState(false);
  const [call811Date, setCall811Date] = useState("");
  const [call811Time, setCall811Time] = useState("");
  const [saving811, setSaving811] = useState(false);

  // Intake form
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeViewOpen, setIntakeViewOpen] = useState(false);
  const [intakeUndoOpen, setIntakeUndoOpen] = useState(false);
  const [intakeClearOpen, setIntakeClearOpen] = useState(false);
  const [intakeUnsavedOpen, setIntakeUnsavedOpen] = useState(false);
  const [intakeData, setIntakeData] = useState<Record<string, any>>({});
  const [savingIntake, setSavingIntake] = useState(false);

  const INTAKE_EMPTY: Record<string, any> = {
    email: "", name: "", phone: "", address: "",
    project_scope: "", project_goals: [], timeline: "", budget: "",
    referral_source: "", existing_features: "", decision_factors: [],
  };

  const intakeHasChanges = () =>
    JSON.stringify(intakeData) !== JSON.stringify(client?.intake_form_data ?? INTAKE_EMPTY);

  const toggleIntakeCheck = (field: "project_goals" | "decision_factors", value: string) => {
    setIntakeData((prev) => {
      const arr: string[] = prev[field] ?? [];
      return { ...prev, [field]: arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value] };
    });
  };
  
  // Fetch client from API
  useEffect(() => {
    const fetchClient = async () => {
      if (!id) return;

      try {
        setLoading(true);
        const data = await clientsAPI.getById(id);
        setClient(data);
        // Prime leadSources with the client's current lead source immediately so the
        // Select trigger shows the correct name before the full list loads (Radix Select
        // does not re-sync the displayed label when options arrive asynchronously after
        // the value is already set).
        if (data?.lead_source) {
          setLeadSources((prev) =>
            prev.some((ls) => ls.id === data.lead_source.id)
              ? prev
              : [data.lead_source, ...prev]
          );
        }
        setError(null);
      } catch (err: any) {
        console.error("Failed to fetch client:", err);
        setError(err.message || "Failed to load client");
      } finally {
        setLoading(false);
      }
    };

    fetchClient();
  }, [id]);

  // Handle return from DocuSign sender view — event=Send means sender clicked Send.
  // Route to the correct document (contract vs certificate) by matching the envelope id.
  useEffect(() => {
    if (!id || !client) return;
    const params = new URLSearchParams(window.location.search);
    const event = params.get("event");
    const envelopeId = params.get("envelopeId");
    if (event === "Send" && envelopeId) {
      // Determine document type from the explicit return-URL marker (deterministic),
      // falling back to envelope-id matching only if the marker is absent.
      const isSub  = params.get("subdocusign") === "sent"
        || (!!client.sub_docusign_envelope_id && envelopeId === client.sub_docusign_envelope_id);
      const isCert = !isSub && (params.get("certdocusign") === "sent"
        || (params.get("docusign") !== "sent" && !!client.cert_docusign_envelope_id && envelopeId === client.cert_docusign_envelope_id));
      const col = isSub ? "sub_docusign_status" : isCert ? "cert_docusign_status" : "docusign_status";
      supabase.from("clients").update({ [col]: "sent_to_client" }).eq("id", id).then(() => {
        setClient((prev: any) => prev ? { ...prev, [col]: "sent_to_client" } : prev);
      });
      // Clean URL params without reloading
      const clean = window.location.pathname;
      window.history.replaceState({}, "", clean);
    }
  }, [id, client?.docusign_envelope_id, client?.cert_docusign_envelope_id, client?.sub_docusign_envelope_id]);

  useEffect(() => {
    if (!id) return;
    projectsAPI.getAll().then((all) => {
      const filtered = all.filter((p: any) => p.client_id === id);
      setClientProjects(filtered);
      if (filtered[0]?.id) {
        commissionPaymentsAPI.getAll({ project_id: filtered[0].id }).then(setProjectCommPayments).catch(console.error);
        // loadGpHealth is NOT called here — clientProposals (fetched separately, in parallel)
        // is very often still empty at this point, which would silently zero out material/
        // labor budgets. A dedicated effect below calls it once clientProposals actually has
        // data, so this mount-time race can't produce a wrong first render.
      }
      // Stale data guard — zero out commission if assigned person was removed
      filtered.forEach((p: any) => {
        const dbUpdates: Record<string, number> = {};
        const stateUpdates: Record<string, any> = {};
        if ((p.commission ?? 0) > 0 && !p.project_manager_id) {
          dbUpdates.commission = 0; dbUpdates.commission_rate = 0;
          stateUpdates.commission = 0; stateUpdates.commissionRate = 0;
        }
        if ((p.salesRepCommission ?? 0) > 0 && !p.sales_rep_id) {
          dbUpdates.sales_rep_commission = 0; dbUpdates.sales_rep_commission_rate = 0;
          stateUpdates.salesRepCommission = 0; stateUpdates.salesRepCommissionRate = 0;
        }
        if (Object.keys(dbUpdates).length > 0) {
          supabase.from("projects").update(dbUpdates).eq("id", p.id).then(() => {
            setClientProjects((prev) => prev.map((proj) => proj.id === p.id ? { ...proj, ...stateUpdates } : proj));
          });
        }
      });
    }).catch(console.error);
    estimatesAPI.getByClient(id).then(setClientProposals).catch(console.error);
    changeOrdersAPI.getByClient(id).then(setClientCOs).catch(console.error);
    appointmentsAPI.getByClient(id).then(setClientAppointments).catch(console.error);
    leadSourcesAPI.getAll().then(setLeadSources).catch(console.error);
    pipelineStagesAPI.getAll().then(setPipelineStages).catch(console.error);
    projectPaymentsAPI.getByClient(id).then(setClientPayments).catch(console.error);
  }, [id]);

  const loadScopeOptions = async () => {
    const { data } = await supabase.from("scope_of_work").select("id, name").eq("is_active", true).order("sort_order");
    setScopeOptions(data ?? []);
  };

  useEffect(() => {
    productsAPI.getCategories()
      .then((cats) => setCategories(cats || []))
      .catch(console.error);
    loadScopeOptions().catch(console.error);
  }, []);

  useRealtimeRefetch(
    () => {
      Promise.all([productsAPI.getCategories()]).then(([cats]) => { setCategories(cats || []); }).catch(console.error);
      loadScopeOptions().catch(console.error);
    },
    ["service_categories", "scope_of_work"],
    "product-manager"
  );


  useEffect(() => {
    if (searchParams.get("payments") === "open") setPaymentTrackingOpen(true);
  }, [searchParams]);

  // When DocuSign sender view redirects back after clicking Send, refresh status
  useEffect(() => {
    if (searchParams.get("docusign") === "sent" && client?.docusign_envelope_id) {
      refreshDocusignStatus();
    }
  }, [searchParams, client?.docusign_envelope_id]);

  // Same for the Certificate of Completion sender view
  useEffect(() => {
    if (searchParams.get("certdocusign") === "sent" && client?.cert_docusign_envelope_id) {
      refreshCertDocusignStatus();
    }
  }, [searchParams, client?.cert_docusign_envelope_id]);

  // Same for the Subcontractor Agreement sender view
  useEffect(() => {
    if (searchParams.get("subdocusign") === "sent" && client?.sub_docusign_envelope_id) {
      refreshSubDocusignStatus();
    }
  }, [searchParams, client?.sub_docusign_envelope_id]);

  // Sync sales rep from client → project when project has none (runs after both are loaded)
  useEffect(() => {
    const project = clientProjects[0];
    if (!client?.sales_rep_id || !project?.id || project.sales_rep_id) return;
    const repRate = (client as any).sales_rep?.commission_rate ?? 0;
    const repName = `${(client as any).sales_rep?.first_name ?? ""} ${(client as any).sales_rep?.last_name ?? ""}`.trim();
    const dbUpdates: Record<string, any> = { sales_rep_id: client.sales_rep_id };
    if (repRate > 0) dbUpdates.sales_rep_commission_rate = repRate;
    supabase.from("projects").update(dbUpdates).eq("id", project.id).then(() => {
      setClientProjects((prev) => prev.map((p) => p.id === project.id
        ? { ...p, sales_rep_id: client.sales_rep_id, salesRepName: repName, salesRepCommissionRate: repRate }
        : p
      ));
    });
  }, [client?.sales_rep_id, clientProjects[0]?.id]);

  const [leadSources, setLeadSources] = useState<any[]>([]);
  const [pipelineStages, setPipelineStages] = useState<any[]>([]);
  const [clientPayments, setClientPayments] = useState<any[]>([]);
  const [paymentTrackingOpen, setPaymentTrackingOpen] = useState(false);
  const paymentDragIndex = useRef<number | null>(null);
  const [paymentDragOver, setPaymentDragOver] = useState<number | null>(null);
  const [addPaymentOpen, setAddPaymentOpen] = useState(false);
  const [markPaidOpen, setMarkPaidOpen] = useState<any>(null);
  const [editPaymentOpen, setEditPaymentOpen] = useState(false);
  const [editPayment, setEditPayment] = useState<any>(null);
  const [savingPayment, setSavingPayment] = useState(false);
  const EMPTY_PAYMENT = { label: "", amount: "", due_date: "", notes: "", stripe_fee_enabled: false };
  const [newPayment, setNewPayment] = useState(EMPTY_PAYMENT);
  const [paidForm, setPaidForm] = useState({ payment_method: "", notes: "", paid_date: new Date().toISOString().split("T")[0] });
  const [downloadingStatement, setDownloadingStatement] = useState(false);
  const [pendingDeletePayment, setPendingDeletePayment] = useState<{ id: string; label: string } | null>(null);
  const [pendingDeleteNote, setPendingDeleteNote] = useState<string | null>(null);
  const [pendingDeleteFile, setPendingDeleteFile] = useState<{ id: string; url: string; name: string } | null>(null);
  const [statementPreviewOpen, setStatementPreviewOpen] = useState(false);
  const [previewRendering, setPreviewRendering] = useState(false);
  const [previewPages, setPreviewPages] = useState<string[]>([]);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [docusignDialogOpen, setDocusignDialogOpen] = useState(false);
  const [refreshingDocusign, setRefreshingDocusign] = useState(false);
  const [openingContractorSigning, setOpeningContractorSigning] = useState(false);
  // Certificate of Completion DocuSign (separate document, tracked via cert_docusign_* columns)
  const [certDocusignDialogOpen, setCertDocusignDialogOpen] = useState(false);
  const [refreshingCertDocusign, setRefreshingCertDocusign] = useState(false);
  const [openingCertSigning, setOpeningCertSigning] = useState(false);
  // Subcontractor Agreement DocuSign (signed by foreman + Owner/GM, tracked via sub_docusign_* columns)
  const [subDocusignDialogOpen, setSubDocusignDialogOpen] = useState(false);
  const [refreshingSubDocusign, setRefreshingSubDocusign] = useState(false);
  const [openingSubSigning, setOpeningSubSigning] = useState(false);
  const [appointmentDialogOpen, setAppointmentDialogOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<any>(null);
  const [appointmentHistoryOpen, setAppointmentHistoryOpen] = useState(false);
  const [purchaseOrdersOpen, setPurchaseOrdersOpen] = useState(false);
  const [fioOpen, setFioOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<any>(null);
  const [costAttributionsOpen, setCostAttributionsOpen] = useState(false);
  const [assignRepOpen, setAssignRepOpen] = useState(false);
  const [assignRepId, setAssignRepId] = useState<string>("");
  const [assignRepList, setAssignRepList] = useState<any[]>([]);
  const [savingRep, setSavingRep] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [notes, setNotes] = useState("");
  const [notesErr, setNotesErr] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [photos, setPhotos] = useState<any[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [noteEntries, setNoteEntries] = useState<any[]>([]);
  const [notesPage, setNotesPage] = useState(1);
  const [selectedNote, setSelectedNote] = useState<any | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState("");
  const [savingNoteEdit, setSavingNoteEdit] = useState(false);
  const [previewFile, setPreviewFile] = useState<{ url: string; name: string } | null>(null);
  const [activityLog, setActivityLog] = useState<any[]>([]);
  // Open-tracking results for emails sent from the CRM (email_tracking.id = activity_log.tracking_id)
  const [emailTracking, setEmailTracking] = useState<Record<string, EmailTrackingRow>>({});
  const [activityPage, setActivityPage] = useState(0);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const [activityLoadingMore, setActivityLoadingMore] = useState(false);
  const [activityTotal, setActivityTotal] = useState(0);
  const [contactAttemptCount, setContactAttemptCount] = useState(0);
  const [activityExpanded, setActivityExpanded] = useState<Set<string>>(new Set());
  const [filesPage, setFilesPage] = useState(1);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  // File types managed in the admin portal (Jonathan, Oct 20 2026); FALLBACK until/unless the table loads
  const [fileTypes, setFileTypes] = useState<FileType[]>(FALLBACK_FILE_TYPES);
  // Files waiting for their "what kind of file / what name" pop-up, handled one at a time
  const [uploadQueue, setUploadQueue] = useState<File[]>([]);
  const [uploadTotal, setUploadTotal] = useState(0);
  const [uploadSaving, setUploadSaving] = useState(false);
  const [editingFile, setEditingFile] = useState<any | null>(null);
  const [editingFileSaving, setEditingFileSaving] = useState(false);
  const [gpHealthOpen, setGpHealthOpen] = useState<Record<string, boolean>>({});
  const [gpHealthData, setGpHealthData] = useState<Record<string, any>>({});
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discardReason, setDiscardReason] = useState("");
  const [discardNote, setDiscardNote] = useState("");
  const [discarding, setDiscarding] = useState(false);
  const [discardReasons, setDiscardReasons] = useState<{ id: string; label: string; requires_note: boolean }[]>([]);
  const [selectedDiscardReasonId, setSelectedDiscardReasonId] = useState("");
  const [competitorName, setCompetitorName] = useState("");
  const [sellingModalOpen, setSellingModalOpen] = useState(false);
  const [sellingProbability, setSellingProbability] = useState("");
  const [sellingCloseDate, setSellingCloseDate] = useState("");
  const [savingSelling, setSavingSelling] = useState(false);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [scopePopoverOpen, setScopePopoverOpen] = useState(false);
  const [portalDialogOpen, setPortalDialogOpen] = useState(false);
  const [portalToken, setPortalToken] = useState<string | null>(null);
  const [portalGenerating, setPortalGenerating] = useState(false);
  const [portalCopied, setPortalCopied] = useState(false);
  const [portalEmailSending, setPortalEmailSending] = useState(false);
  const [portalEmailSent, setPortalEmailSent] = useState(false);
  const [portalEmailPreviewOpen, setPortalEmailPreviewOpen] = useState(false);
  const [portalDialogTab, setPortalDialogTab] = useState("link");
  const [statementEmailOpen, setStatementEmailOpen] = useState(false);
  const [statementEmailSending, setStatementEmailSending] = useState(false);
  const [statementEmailSent, setStatementEmailSent] = useState(false);
  const ITEMS_PER_PAGE = 10;
  const FILES_PER_PAGE = 5;
  
  // Auto-move SOLD → ACTIVE when start date has passed
  useEffect(() => {
    if (!client || !id) return;
    if (client.status !== "sold") return;
    if (justMovedToSoldRef.current) return;
    const project = clientProjects[0];
    if (!project?.id || !project.startDate || project.startDate > todayInBusinessZone()) return;
    let cancelled = false;
    (async () => {
      // After a date edit the client reloads before its projects, so the start date in state can still be the old
      // one. Re-read it, otherwise a job just moved back to Sold is flipped straight to Active again.
      const { data: fresh } = await supabase.from("projects").select("start_date").eq("id", project.id).maybeSingle();
      if (cancelled || justMovedToSoldRef.current) return;
      if (!fresh?.start_date || fresh.start_date > todayInBusinessZone()) return;
      const { data: moved, error } = await supabase
        .from("clients").update({ status: "active" }).eq("id", id).eq("status", "sold").select("id");
      if (error || !moved?.length) return;
      await projectsAPI.update(project.id, { status: "active", active_at: new Date().toISOString() });
      setClient((prev: any) => prev?.id === id ? { ...prev, status: "active" } : prev);
      setClientProjects((prev) => prev.map((p) => p.id === project.id ? { ...p, status: "active" } : p));
      logStageHistory(id, "sold", "active", null);
      activityLogAPI.create({ client_id: id, action_type: "status_changed", description: "Automatically moved to Active — start date reached" }).then(loadActivityLog).catch(() => {});
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [client?.status, clientProjects.length]);

  // DB triggers (migrations 049+050) keep total_costs/gross_profit/profit_margin current.
  // No need to auto-fetch live GP on load — stored values are already correct.

  // Load photos, notes and activity log when client loads
  useEffect(() => {
    if (client && id) {
      loadPhotos();
      loadNotes();
      loadActivityLog();
      setSelectedScopes(Array.isArray(client.scope_of_work) ? client.scope_of_work : []);
    }
  }, [client?.id]);

  // Pre-load discard reasons so the dropdown is ready before the dialog opens
  useEffect(() => {
    supabase.from("discard_reasons").select("id, label, requires_note").eq("is_active", true).order("sort_order")
      .then(({ data }) => { if (data) setDiscardReasons(data); });
  }, []);

  const loadNotes = async () => {
    if (!id) return;
    try {
      const data = await notesAPI.getByClient(id);
      setNoteEntries(data || []);
    } catch (error) {
      console.error("Failed to load notes:", error);
    }
  };

  useRealtimeRefetch(loadNotes, ["client_notes"], `notes-${id}`);

  const refreshDocusignStatus = async () => {
    if (!client?.docusign_envelope_id) return;
    setRefreshingDocusign(true);
    try {
      const response = await fetch(
        `https://${projectId}.supabase.co/functions/v1/make-server-9d56a30d/docusign/status/${client.docusign_envelope_id}`,
        { headers: { Authorization: await staffAuthHeader() } }
      );
      if (!response.ok) return;
      const data = await response.json();
      const dsStatus = data.status; // DocuSign envelope status: completed, sent, declined, voided

      let clientStatus = client.docusign_status;
      let completedDate = client.docusign_completed_date;

      if (dsStatus === "completed") {
        clientStatus = "completed";
        completedDate = data.completedDateTime || new Date().toISOString();
      } else if (dsStatus === "sent") {
        clientStatus = "sent_to_client";
      } else if (dsStatus === "declined") {
        clientStatus = "declined";
      } else if (dsStatus === "voided") {
        clientStatus = "voided";
      }

      if (clientStatus !== client.docusign_status) {
        await supabase.from("clients").update({
          docusign_status: clientStatus,
          docusign_completed_date: completedDate ?? null,
        }).eq("id", client.id);
        setClient((prev: any) => ({ ...prev, docusign_status: clientStatus, docusign_completed_date: completedDate }));
        if (clientStatus === "completed" && client.docusign_status !== "completed") {
          const clientName = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim();
          notificationsAPI.create({
            type: "docusign_completed",
            title: "DocuSign Completed",
            message: `${clientName} has signed the contract.`,
            link: `/clients/${client.id}`,
          }).catch(() => {});
        }
      }
    } catch (e) {
      console.error("Failed to refresh DocuSign status:", e);
    } finally {
      setRefreshingDocusign(false);
    }
  };

  const openSenderView = async () => {
    if (!client?.docusign_envelope_id) return;
    setOpeningContractorSigning(true);
    try {
      const response = await fetch(
        `https://${projectId}.supabase.co/functions/v1/make-server-9d56a30d/docusign/get-sender-view`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: await staffAuthHeader() },
          body: JSON.stringify({
            envelopeId: client.docusign_envelope_id,
            returnUrl: `${window.location.origin}/clients/${client.id}?docusign=sent`,
          }),
        }
      );
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.details || err.error || "Failed to open document");
      }
      const data = await response.json();
      window.open(data.senderViewUrl, "_blank");
    } catch (e: any) {
      toast.error(e.message || "Failed to open document");
    } finally {
      setOpeningContractorSigning(false);
    }
  };

  // ── Certificate of Completion DocuSign (mirrors the contract flow, cert_ columns) ──
  const refreshCertDocusignStatus = async () => {
    if (!client?.cert_docusign_envelope_id) return;
    setRefreshingCertDocusign(true);
    try {
      const response = await fetch(
        `https://${projectId}.supabase.co/functions/v1/make-server-9d56a30d/docusign/status/${client.cert_docusign_envelope_id}`,
        { headers: { Authorization: await staffAuthHeader() } }
      );
      if (!response.ok) return;
      const data = await response.json();
      const dsStatus = data.status;

      let certStatus = client.cert_docusign_status;
      let completedDate = client.cert_docusign_completed_date;

      if (dsStatus === "completed") {
        certStatus = "completed";
        completedDate = data.completedDateTime || new Date().toISOString();
      } else if (dsStatus === "sent") {
        certStatus = "sent_to_client";
      } else if (dsStatus === "declined") {
        certStatus = "declined";
      } else if (dsStatus === "voided") {
        certStatus = "voided";
      }

      if (certStatus !== client.cert_docusign_status) {
        await supabase.from("clients").update({
          cert_docusign_status: certStatus,
          cert_docusign_completed_date: completedDate ?? null,
        }).eq("id", client.id);
        setClient((prev: any) => ({ ...prev, cert_docusign_status: certStatus, cert_docusign_completed_date: completedDate }));
        if (certStatus === "completed" && client.cert_docusign_status !== "completed") {
          const clientName = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim();
          notificationsAPI.create({
            type: "cert_docusign_completed",
            title: "Certificate of Completion Signed",
            message: `${clientName} has signed the Certificate of Completion.`,
            link: `/clients/${client.id}`,
          }).catch(() => {});
        }
      }
    } catch (e) {
      console.error("Failed to refresh Certificate DocuSign status:", e);
    } finally {
      setRefreshingCertDocusign(false);
    }
  };

  const openCertSenderView = async () => {
    if (!client?.cert_docusign_envelope_id) return;
    setOpeningCertSigning(true);
    try {
      const response = await fetch(
        `https://${projectId}.supabase.co/functions/v1/make-server-9d56a30d/docusign/get-sender-view`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: await staffAuthHeader() },
          body: JSON.stringify({
            envelopeId: client.cert_docusign_envelope_id,
            returnUrl: `${window.location.origin}/clients/${client.id}?certdocusign=sent`,
          }),
        }
      );
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.details || err.error || "Failed to open document");
      }
      const data = await response.json();
      window.open(data.senderViewUrl, "_blank");
    } catch (e: any) {
      toast.error(e.message || "Failed to open document");
    } finally {
      setOpeningCertSigning(false);
    }
  };

  // ── Subcontractor Agreement DocuSign (mirrors the cert flow, sub_ columns) ──
  const refreshSubDocusignStatus = async () => {
    if (!client?.sub_docusign_envelope_id) return;
    setRefreshingSubDocusign(true);
    try {
      const response = await fetch(
        `https://${projectId}.supabase.co/functions/v1/make-server-9d56a30d/docusign/status/${client.sub_docusign_envelope_id}`,
        { headers: { Authorization: await staffAuthHeader() } }
      );
      if (!response.ok) return;
      const data = await response.json();
      const dsStatus = data.status;

      let subStatus = client.sub_docusign_status;
      let completedDate = client.sub_docusign_completed_date;

      if (dsStatus === "completed") {
        subStatus = "completed";
        completedDate = data.completedDateTime || new Date().toISOString();
      } else if (dsStatus === "sent") {
        subStatus = "sent_to_client";
      } else if (dsStatus === "declined") {
        subStatus = "declined";
      } else if (dsStatus === "voided") {
        subStatus = "voided";
      }

      if (subStatus !== client.sub_docusign_status) {
        await supabase.from("clients").update({
          sub_docusign_status: subStatus,
          sub_docusign_completed_date: completedDate ?? null,
        }).eq("id", client.id);
        setClient((prev: any) => ({ ...prev, sub_docusign_status: subStatus, sub_docusign_completed_date: completedDate }));
        if (subStatus === "completed" && client.sub_docusign_status !== "completed") {
          notificationsAPI.create({
            type: "sub_docusign_completed",
            title: "Subcontractor Agreement Signed",
            message: `The Subcontractor Agreement has been fully signed.`,
            link: `/clients/${client.id}`,
          }).catch(() => {});
        }
      }
    } catch (e) {
      console.error("Failed to refresh Subcontractor DocuSign status:", e);
    } finally {
      setRefreshingSubDocusign(false);
    }
  };

  const openSubSenderView = async () => {
    if (!client?.sub_docusign_envelope_id) return;
    setOpeningSubSigning(true);
    try {
      const response = await fetch(
        `https://${projectId}.supabase.co/functions/v1/make-server-9d56a30d/docusign/get-sender-view`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: await staffAuthHeader() },
          body: JSON.stringify({
            envelopeId: client.sub_docusign_envelope_id,
            returnUrl: `${window.location.origin}/clients/${client.id}?subdocusign=sent`,
          }),
        }
      );
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.details || err.error || "Failed to open document");
      }
      const data = await response.json();
      window.open(data.senderViewUrl, "_blank");
    } catch (e: any) {
      toast.error(e.message || "Failed to open document");
    } finally {
      setOpeningSubSigning(false);
    }
  };

  const buildStatementPages = async (): Promise<{ pageImages: string[]; pdf: jsPDF } | null> => {
    await document.fonts.ready;
    const SCALE = 3;
    const baseOpts = { scale: SCALE, useCORS: true, allowTaint: false, logging: false };
    const headerEl = document.getElementById("payment-stmt-header");
    const bodyEl   = document.getElementById("payment-stmt-body");
    const theadEl  = document.getElementById("payment-stmt-thead");
    if (!headerEl || !bodyEl) return null;

    const [headerCanvas, bodyCanvas, theadCanvas] = await Promise.all([
      html2canvas(headerEl as HTMLElement, { ...baseOpts, backgroundColor: "#0A0A0A" }),
      html2canvas(bodyEl   as HTMLElement, { ...baseOpts, backgroundColor: "#ffffff" }),
      theadEl ? html2canvas(theadEl as HTMLElement, { ...baseOpts, backgroundColor: "#ffffff" }) : Promise.resolve(null),
    ]);

    const pageW = 595.28; // A4 pt
    const pageH = 841.89;
    // All canvases share the same px/pt ratio based on body (794px component width)
    const pxPerPt = bodyCanvas.width / pageW;
    const toPt    = (c: HTMLCanvasElement) => c.height / pxPerPt;

    const headerH = toPt(headerCanvas);
    const bodyH   = toPt(bodyCanvas);

    // thead is narrower (table has 48px padding each side inside 794px container)
    // place it with matching x-offset so it aligns with the table on page 1
    const theadW  = theadCanvas ? theadCanvas.width  / pxPerPt : pageW;
    const theadH  = theadCanvas ? theadCanvas.height / pxPerPt : 0;
    const theadX  = (pageW - theadW) / 2; // matches the 48px table padding
    const THEAD_GAP = 6; // pt gap above repeated column header

    const slotH = pageH - headerH;
    const slotP1 = slotH;
    const slotP2 = slotH - theadH - THEAD_GAP;

    const findSafeCutPx = (src: HTMLCanvasElement, desiredPx: number, searchBackPx: number): number => {
      if (desiredPx >= src.height) return src.height;
      const ctx = src.getContext("2d")!;
      const stripW = 120, stripX = Math.floor((src.width - stripW) / 2);
      const scanTop = Math.max(0, desiredPx - searchBackPx);
      const scanH = desiredPx - scanTop;
      if (scanH <= 1) return desiredPx;
      const { data } = ctx.getImageData(stripX, scanTop, stripW, scanH);
      for (let dy = scanH - 1; dy >= 0; dy--) {
        let clear = true;
        for (let x = 0; x < stripW; x += 6) {
          const i = (dy * stripW + x) * 4;
          if (data[i] < 195 || data[i + 1] < 195 || data[i + 2] < 195) { clear = false; break; }
        }
        if (clear) return scanTop + dy;
      }
      return desiredPx;
    };

    const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageImages: string[] = [];
    let bodyConsumedPt = 0;
    let page = 0;

    const hImg  = headerCanvas.toDataURL("image/jpeg", 0.97);
    const thImg = theadCanvas  ? theadCanvas.toDataURL("image/jpeg", 0.97) : null;

    while (bodyConsumedPt < bodyH - 1) {
      if (page > 0) pdf.addPage();

      const availSlot = page === 0 ? slotP1 : slotP2;
      const remaining = bodyH - bodyConsumedPt;
      let sliceHpt: number;
      if (remaining <= availSlot + 1) {
        sliceHpt = remaining;
      } else {
        const consumedPx  = Math.round(bodyConsumedPt * pxPerPt);
        const idealCutPx  = consumedPx + Math.round(availSlot * pxPerPt);
        const safeCutPx   = findSafeCutPx(bodyCanvas, idealCutPx, Math.round(60 * pxPerPt));
        sliceHpt = Math.max((safeCutPx - consumedPx) / pxPerPt, availSlot * 0.4);
      }
      const srcYpx  = Math.round(bodyConsumedPt * pxPerPt);
      const sliceHpx = Math.round(sliceHpt * pxPerPt);

      // ── Compose preview page canvas ──────────────────────────────────
      const pgW = headerCanvas.width;
      const pgH = Math.round(pgW * (pageH / pageW));
      const pc  = document.createElement("canvas");
      pc.width  = pgW;
      pc.height = pgH;
      const ctx = pc.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pgW, pgH);

      const hHpx   = Math.round(headerH * pxPerPt);
      const thHpx  = theadCanvas ? theadCanvas.height : 0;
      const thXpx  = theadCanvas ? Math.round((pgW - theadCanvas.width) / 2) : 0;
      const gapPx  = Math.round(THEAD_GAP * pxPerPt);

      // Header
      ctx.drawImage(headerCanvas, 0, 0, pgW, hHpx);
      let curY = hHpx;

      // Repeated column header on page 2+
      if (page > 0 && theadCanvas) {
        curY += gapPx;
        ctx.drawImage(theadCanvas, thXpx, curY);
        curY += thHpx;
      }

      // Body slice
      const sliceC = document.createElement("canvas");
      sliceC.width  = bodyCanvas.width;
      sliceC.height = sliceHpx;
      sliceC.getContext("2d")!.drawImage(bodyCanvas, 0, srcYpx, bodyCanvas.width, sliceHpx, 0, 0, bodyCanvas.width, sliceHpx);
      ctx.drawImage(sliceC, 0, curY, pgW, sliceHpx);

      pageImages.push(pc.toDataURL("image/jpeg", 0.92));

      // ── PDF page ─────────────────────────────────────────────────────
      pdf.addImage(hImg, "JPEG", 0, 0, pageW, headerH);
      let pdfY = headerH;

      if (page > 0 && thImg && theadCanvas) {
        pdfY += THEAD_GAP;
        pdf.addImage(thImg, "JPEG", theadX, pdfY, theadW, theadH);
        pdfY += theadH;
      }

      const sliceDataUrl = sliceC.toDataURL("image/jpeg", 0.97);
      pdf.addImage(sliceDataUrl, "JPEG", 0, pdfY, pageW, sliceHpt);
      pdfY += sliceHpt;

      const gapH = pageH - pdfY;
      if (gapH > 0) { pdf.setFillColor(255, 255, 255); pdf.rect(0, pdfY, pageW, gapH, "F"); }

      bodyConsumedPt += sliceHpt;
    }

    return { pageImages, pdf };
  };

  const handleDownloadStatement = async () => {
    setDownloadingStatement(true);
    await new Promise((r) => setTimeout(r, 80));
    try {
      const result = await buildStatementPages();
      if (!result) return;
      const clientName = `${client?.first_name ?? ""} ${client?.last_name ?? ""}`.trim().replace(/\s+/g, "-");
      result.pdf.save(`Investment-Statement-${clientName}.pdf`);
      activityLogAPI.create({ client_id: id!, action_type: "payment_receipt_exported", description: `Payment statement downloaded` }).catch(() => {});
    } catch {
      toast.error("Failed to generate statement — please try again.");
    } finally {
      setDownloadingStatement(false);
    }
  };

  const handleOpenPreview = async () => {
    setStatementPreviewOpen(true);
    setPreviewRendering(true);
    setPreviewPages([]);
    await new Promise((r) => setTimeout(r, 80));
    try {
      const result = await buildStatementPages();
      if (result) setPreviewPages(result.pageImages);
    } catch { /* fallback to component view */ } finally {
      setPreviewRendering(false);
    }
  };

  const loadEmailTracking = async (entries: any[]) => {
    const ids = [...new Set(entries.map((e) => e.tracking_id).filter(Boolean))] as string[];
    if (ids.length === 0) return;
    const { data } = await supabase.from("email_tracking").select("id, first_opened_at, last_opened_at, open_count").in("id", ids);
    setEmailTracking((prev) => {
      const next = { ...prev };
      for (const r of (data ?? []) as EmailTrackingRow[]) next[r.id] = r;
      return next;
    });
  };

  useEffect(() => { loadEmailTracking(activityLog); }, [activityLog]);
  useRealtimeRefetch(() => { loadEmailTracking(activityLog); }, ["email_tracking"], `email-opens-${id}`);

  useEffect(() => {
    fileTypesAPI.getAll().then((t) => { if (t.length > 0) setFileTypes(t); }).catch(() => {});
  }, []);

  const loadActivityLog = async () => {
    if (!id) return;
    try {
      const [{ data, hasMore, total }, { count }] = await Promise.all([
        activityLogAPI.getByClient(id, 0),
        supabase
          .from("activity_log")
          .select("*", { count: "exact", head: true })
          .eq("client_id", id)
          .eq("action_type", "contact_attempt"),
      ]);
      setActivityLog(data);
      setActivityPage(0);
      setActivityHasMore(hasMore);
      setActivityTotal(total);
      setContactAttemptCount(count ?? 0);
    } catch (error) {
      console.error("Failed to load activity log:", error);
    }
  };

  const loadMoreActivity = async () => {
    if (!id || activityLoadingMore) return;
    try {
      setActivityLoadingMore(true);
      const nextPage = activityPage + 1;
      const { data, hasMore } = await activityLogAPI.getByClient(id, nextPage);
      setActivityLog((prev) => [...prev, ...data]);
      setActivityPage(nextPage);
      setActivityHasMore(hasMore);
    } catch {
      toast.error("Failed to load more activity");
    } finally {
      setActivityLoadingMore(false);
    }
  };

  useRealtimeRefetch(loadActivityLog, ["activity_log"], `activity-${id}`);
  useRealtimeRefetch(() => { if (id) changeOrdersAPI.getByClient(id).then(setClientCOs).catch(console.error); }, ["change_orders"], `cos-${id}`);
  useRealtimeRefetch(() => { if (id) estimatesAPI.getByClient(id).then(setClientProposals).catch(console.error); }, ["estimates"], `proposals-${id}`);

  const loadPhotos = async () => {
    if (!id) return;
    try {
      const data = await photosAPI.getAll(id);
      setPhotos(data || []);
    } catch (error) {
      console.error("Failed to load photos:", error);
    }
  };

  // Files list (incl. auto-uploaded signed contract / certificate PDFs from the DocuSign webhook)
  useRealtimeRefetch(loadPhotos, ["client_files"], `files-${id}`);
  // the pipeline quick view links here with #site-photos: scroll to the gallery once the photos have loaded
  useEffect(() => {
    if (window.location.hash === "#site-photos" && photos.length > 0) {
      document.getElementById("site-photos")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [photos.length]);

  const handleSaveNotes = async () => {
    if (!notes.trim()) { setNotesErr("Note cannot be empty."); return; }
    if (!id) return;
    setNotesErr("");
    try {
      setSavingNotes(true);
      const noteContent = notes.trim();
      await notesAPI.create({ client_id: id, content: noteContent });
      setNotes("");
      await loadNotes();
      activityLogAPI.create({ client_id: id, action_type: "note_added", description: `Note added: "${noteContent.slice(0, 80)}${noteContent.length > 80 ? "…" : ""}"` }).then(loadActivityLog).catch(() => {});
      toast.success("Note saved");
    } catch (error: any) {
      console.error("Failed to save note:", error);
      toast.error("Failed to save note");
    } finally {
      setSavingNotes(false);
    }
  };
  
  // Picking or dropping files no longer uploads straight away: a pop-up first asks what kind of file each one is
  // and what to call it (Jonathan, Oct 20 2026). Files are handled one at a time.
  const queueFiles = (files: File[]) => {
    if (!id || files.length === 0) return;
    setUploadQueue(files);
    setUploadTotal(files.length);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    queueFiles(Array.from(e.target.files));
    e.target.value = "";
  };

  const handleFileDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    queueFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const advanceUploadQueue = () => {
    setUploadQueue((q) => {
      const rest = q.slice(1);
      if (rest.length === 0) setUploadTotal(0);
      return rest;
    });
  };

  const handleUploadSave = async (name: string, type: string) => {
    const file = uploadQueue[0];
    if (!id || !file) return;
    setUploadSaving(true);
    setUploadingPhoto(true);
    try {
      await photosAPI.upload(id, file, type, name);
      activityLogAPI.create({ client_id: id, action_type: "file_uploaded", description: `File uploaded: "${name}"` }).then(loadActivityLog).catch(() => {});
      toast.success(`Uploaded ${name}`);
      advanceUploadQueue();
      loadPhotos();
    } catch (error: any) {
      console.error("Failed to upload file:", error);
      toast.error(`Failed to upload ${file.name}`);
    } finally {
      setUploadSaving(false);
      setUploadingPhoto(false);
    }
  };

  const handleEditFileSave = async (name: string, type: string) => {
    if (!editingFile) return;
    setEditingFileSaving(true);
    try {
      await filesAPI.update(editingFile.id, { file_name: name, file_type: type });
      activityLogAPI.create({ client_id: id!, action_type: "file_updated", description: `File updated: "${name}"` }).then(loadActivityLog).catch(() => {});
      toast.success("File updated");
      setEditingFile(null);
      loadPhotos();
    } catch (error: any) {
      console.error("Failed to update file:", error);
      toast.error("Failed to update file");
    } finally {
      setEditingFileSaving(false);
    }
  };

  const handleDeletePhoto = async (fileId: string, fileUrl: string, fileName: string) => {
    try {
      await photosAPI.delete(fileId, fileUrl);
      activityLogAPI.create({ client_id: id!, action_type: "file_deleted", description: `File deleted: "${fileName}"` }).then(loadActivityLog).catch(() => {});
      toast.success("File deleted");
      loadPhotos();
    } catch (error: any) {
      console.error("Failed to delete photo:", error);
      toast.error("Failed to delete photo");
    }
  };
  
  const stageOrder = ['prospect', 'scheduled', 'selling', 'sold', 'active', 'completed'];
  const isBackwardMove = (target: string) => {
    const currentIdx = stageOrder.indexOf(client?.status?.toLowerCase() ?? '');
    const targetIdx = stageOrder.indexOf(target.toLowerCase());
    return currentIdx > 0 && targetIdx >= 0 && targetIdx < currentIdx;
  };
  const handleStageClick = (target: string, forwardAction: () => void) => {
    if (isBackwardMove(target)) {
      const current = client?.status?.toLowerCase() ?? "";
      const hasSignedContract = client?.docusign_status === "completed";

      if (current === "selling" && (target.toLowerCase() === "prospect" || target.toLowerCase() === "scheduled")) {
        if (hasSignedContract) {
          toast.error("Cannot move backward — a signed contract is present.");
        } else {
          setBackwardTargetStatus(target);
          setBackwardReason("");
          setBackwardConfirmOpen(true);
        }
      } else if (current === "scheduled" && target.toLowerCase() === "prospect") {
        setBackwardTargetStatus(target);
        setBackwardReason("");
        setBackwardConfirmOpen(true);
      } else if (current === "active" && target.toLowerCase() === "sold") {
        setBackwardTargetStatus(target);
        setBackwardReason("");
        setBackwardConfirmOpen(true);
      } else {
        toast.error(`Cannot move back to ${target}. The pipeline can only move forward from ${client?.status ?? "this stage"}.`);
      }
    } else {
      forwardAction();
    }
  };

  const logStageHistory = (clientId: string, fromStage: string | null, toStage: string, userId: string | null) => {
    supabase.from("stage_history").insert({
      client_id: clientId,
      from_stage: fromStage,
      to_stage: toStage,
      changed_at: new Date().toISOString(),
      changed_by: userId,
    }).then(null, () => {});
  };

  const handleStatusChange = async (newStatus: string, silent = false) => {
    if (!client) return;
    try {
      setUpdating(true);
      const matchingStage = pipelineStages.find(
        (s) => s.name.toLowerCase() === newStatus.toLowerCase()
      );
      const { data: { user } } = await supabase.auth.getUser();
      await clientsAPI.update(client.id, {
        status: newStatus,
        pipeline_stage_id: matchingStage?.id ?? client.pipeline_stage_id,
      });
      logStageHistory(client.id, client.status, newStatus, user?.id ?? null);
      // Keep project status in sync with client status
      const activeProject = clientProjects[0];
      if (activeProject?.id) {
        const projectUpdate: Record<string, any> = { status: newStatus };
        if (newStatus === "scheduled") {
          projectUpdate.scheduled_at = new Date().toISOString();
          projectUpdate.scheduled_by = user?.id ?? null;
        }
        await projectsAPI.update(activeProject.id, projectUpdate).catch(() => {});
      }
      setClient({ ...client, status: newStatus, pipeline_stage_id: matchingStage?.id ?? client.pipeline_stage_id });
      projectsAPI.getAll().then((all: any[]) => setClientProjects(all.filter((p: any) => p.client_id === id))).catch(console.error);
      if (!silent) {
        activityLogAPI.create({ client_id: client.id, action_type: "status_changed", description: `Status changed to "${newStatus}"` }).then(loadActivityLog).catch(() => {});
      }
      toast.success(`Moved to ${newStatus}`);
    } catch (err: any) {
      console.error("Failed to update client status:", err);
      toast.error(err.message || "Failed to update status");
    } finally {
      setUpdating(false);
    }
  };

  const handleDiscard = async () => {
    if (!client) return;
    setDiscarding(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const selectedReason = discardReasons.find((r) => r.id === selectedDiscardReasonId);
      const reasonLabel = selectedReason?.label ?? discardReason;
      await clientsAPI.update(client.id, {
        is_discarded: true,
        discarded_at: new Date().toISOString(),
        discarded_reason: `${reasonLabel}${discardNote.trim() ? ` — ${discardNote.trim()}` : ""}`,
        discarded_by: user?.id ?? null,
        discard_reason_id: selectedDiscardReasonId || null,
        discard_note: discardNote.trim() || null,
        competitor_name: competitorName.trim() || null,
        discarded_from_stage: client.status ?? null,
      });
      logStageHistory(client.id, client.status, "discarded", user?.id ?? null);
      const discardedOnLabel = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      activityLogAPI.create({ client_id: client.id, action_type: "status_changed", description: `Client discarded on ${discardedOnLabel}: ${reasonLabel}${discardNote.trim() ? ` — ${discardNote.trim()}` : ""}` }).catch(() => {});
      toast.success("Client discarded. You can revive them anytime.");
      setDiscardOpen(false);
      setDiscardReason("");
      setDiscardNote("");
      setSelectedDiscardReasonId("");
      setCompetitorName("");
    } catch (err: any) {
      toast.error(err.message || "Failed to discard client");
    } finally {
      setDiscarding(false);
    }
  };

  const handleConfirm811 = async () => {
    if (!client || !call811Date || !call811Time) return;
    setSaving811(true);
    try {
      const completedAt = new Date(`${call811Date}T${call811Time}`).toISOString();
      const { data: { user } } = await supabase.auth.getUser();
      await supabase.from("clients").update({
        call_811_completed_at: completedAt,
        call_811_completed_by: user?.id ?? null,
      }).eq("id", client.id);

      // Notify all admin + project_manager users (Jonathan + DeWayne)
      const { data: admins } = await supabase
        .from("profiles")
        .select("id, first_name, last_name")
        .in("role", ["admin", "project_manager"])
        .eq("is_active", true);

      const clientName = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim();
      const displayDate = new Date(`${call811Date}T${call811Time}`).toLocaleString("en-US", {
        month: "short", day: "numeric", year: "numeric",
        hour: "numeric", minute: "2-digit",
      });

      await supabase.from("notifications").insert({
        type: "call_811",
        title: "811 Call Confirmed",
        message: `811 was called for ${clientName} on ${displayDate}. Utility location services satisfied.`,
        link: `/clients/${client.id}`,
        created_by: user?.id ?? null,
      });

      activityLogAPI.create({
        client_id: client.id,
        action_type: "note_added",
        description: `811 call confirmed — satisfied on ${displayDate}`,
      }).catch(() => {});

      setClient({ ...client, call_811_completed_at: completedAt });
      toast.success("811 confirmed — team has been notified.");
      setCall811Open(false);
      setCall811Date("");
      setCall811Time("");
    } catch (err: any) {
      toast.error(err.message || "Failed to save 811 confirmation.");
    } finally {
      setSaving811(false);
    }
  };

  const loadGpHealth = async (projectId: string) => {
    try {
      const receipts = await receiptsAPI.getByProject(projectId);
      // Use accepted proposal, fall back to most recent non-declined (move-to-sold may not set "accepted")
      const acceptedProposal = clientProposals.find((p) => p.status === "accepted");
      const lineItems = acceptedProposal?.line_items ?? [];
      const estimateTotalCost = acceptedProposal?.total_cost ?? 0;

      // FIO assigned labor — sum across all FIOs for this project (one per foreman)
      const fios = await fioAPI.getByProject(projectId).catch(() => [] as any[]);
      // Planned PM Labor Hours sold on the accepted proposal (a real cost; BAD/PM revenue is already
      // inside the contract value)
      const pmLaborRows = acceptedProposal?.id
        ? ((await supabase.from("estimate_pm_labor_items").select("hours, hourly_rate").eq("estimate_id", acceptedProposal.id)).data ?? [])
        : [];
      const fioItems = fios.flatMap((f: any) => f.items ?? []);
      const fioAssigned = fioItems.reduce((s: number, item: any) =>
        s + (parseFloat(item.labor_cost_per_unit) || 0) * (parseFloat(item.quantity) || 0), 0);

      // Actual labor paid via FIO crew payments — aggregate across all FIOs
      const crewPaymentArrays = await Promise.all(
        fios.filter((f: any) => f.id).map((f: any) => fioAPI.getCrewPayments(f.id).catch(() => [] as any[]))
      );
      const allCrewPayments = crewPaymentArrays.flat();
      const laborFromCrewPayments = allCrewPayments.reduce((s: number, cp: any) =>
        s + (parseFloat(cp.amount_paid) || 0), 0);

      // Shared with clients.ts's list view (see financials.ts) so the two can't drift
      // out of sync the way "Active" tab GP% vs this detail page's GP% just did.
      const {
        materialBudget: effectiveMaterialBudget,
        laborBudget: effectiveLaborBudget,
        materialActual,
        laborActual: laborPaid,
        laborProjected,
        isFallbackBudget,
        taxAmount,
        pmLaborPlannedCost,
        pmLaborActualCost,
      } = aggregateProjectCosts({
        lineItems,
        estimateTotalCost,
        receipts,
        fioItems,
        crewPayments: allCrewPayments,
        estimateTaxAmount: acceptedProposal?.tax_amount ?? 0,
        pmLaborItems: pmLaborRows,
        pmLaborActualHours: acceptedProposal?.pm_labor_actual_hours ?? null,
      });

      // Mileage attributed to this job (approved/paid, non-personal) — matches migration 095
      const mileageTrips = await mileageTripsAPI.getProjectCostTrips(projectId).catch(() => [] as any[]);
      let mileageActual = 0;
      for (const t of mileageTrips as any[]) mileageActual += Number((t as any).payout || 0);

      // Commission payments for this project (PM + Sales Rep combined, and split per role)
      const commPayments = await commissionPaymentsAPI.getAll({ project_id: projectId }).catch(() => [] as any[]);
      const commPaid = commPayments
        .filter((c: any) => c.status === "processed")
        .reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0);
      const commDue = commPayments
        .filter((c: any) => c.status === "pending")
        .reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0);

      const pmProfileId = clientProjects[0]?.project_manager_id ?? null;
      const repProfileId = clientProjects[0]?.sales_rep_id ?? null;
      const pmCommPaid = pmProfileId
        ? commPayments.filter((c: any) => c.profile_id === pmProfileId && c.status === "processed").reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0)
        : 0;
      const pmCommDue = pmProfileId
        ? commPayments.filter((c: any) => c.profile_id === pmProfileId && c.status === "pending").reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0)
        : 0;
      const repCommPaid = repProfileId
        ? commPayments.filter((c: any) => c.profile_id === repProfileId && c.status === "processed").reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0)
        : 0;
      const repCommDue = repProfileId
        ? commPayments.filter((c: any) => c.profile_id === repProfileId && c.status === "pending").reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0)
        : 0;
      // Anything left over belongs to someone no longer assigned to this project (e.g. a
      // previously removed PM/rep who still has paid or pending commission on record) — never
      // silently fold this into the Total without a label, or the Total won't match PM + Rep.
      const otherCommPaid = Math.max(0, commPaid - pmCommPaid - repCommPaid);
      const otherCommDue = Math.max(0, commDue - pmCommDue - repCommDue);

      setGpHealthData((prev) => ({
        ...prev,
        [projectId]: {
          materialBudget: effectiveMaterialBudget,
          laborBudget: effectiveLaborBudget,
          materialActual,
          laborActual: laborPaid,
          laborProjected,
          mileageActual,
          commPaid,
          commDue,
          pmCommPaid,
          pmCommDue,
          repCommPaid,
          repCommDue,
          otherCommPaid,
          otherCommDue,
          fioAssigned,
          crewPaid: laborFromCrewPayments,
          receipts,
          isFallbackBudget,
          taxAmount,
          pmLaborPlannedCost,
          pmLaborActualCost,
        },
      }));
    } catch {
      toast.error("Failed to load financial data — please refresh the page.");
    }
  };

  // Runs loadGpHealth once clientProposals has actually loaded (fetched separately, in
  // parallel, from the effect that sets clientProjects) — fixes a mount-time race where the
  // Financial Health panel could briefly show $0 material/labor budgets, and the header
  // Gross Profit/GP% could show the full contract value, until something else happened to
  // re-trigger a reload.
  useEffect(() => {
    const projectId = clientProjects[0]?.id;
    const status = clientProjects[0]?.status ?? "";
    if (projectId && clientProposals.length > 0 && ["sold", "active", "completed"].includes(status)) {
      loadGpHealth(projectId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientProjects[0]?.id, clientProjects[0]?.status, clientProposals]);

  useRealtimeRefetch(
    () => {
      const projectId = clientProjects[0]?.id;
      if (projectId) loadGpHealth(projectId);
    },
    ["field_installation_orders", "fio_crew_payments", "project_receipts", "project_payments"],
    `financials-${id}`
  );

  useRealtimeRefetch(
    () => {
      if (id) {
        Promise.all([
          clientsAPI.getById(id),
          projectsAPI.getAll(),
          projectPaymentsAPI.getByClient(id),
        ])
          .then(([clientData, allProjects, payments]) => {
            setClient(clientData);
            setClientProjects(allProjects.filter((p: any) => p.client_id === id));
            setClientPayments(payments);
          })
          .catch(console.error);
      }
    },
    ["clients", "projects", "project_payments"],
    `client-core-${id}`
  );

  const toggleGPHealth = (projectId: string) => {
    const isOpen = gpHealthOpen[projectId];
    setGpHealthOpen((prev) => ({ ...prev, [projectId]: !isOpen }));
    if (!isOpen) loadGpHealth(projectId);
  };

  const handleMoveToSelling = async () => {
    if (!sellingProbability || !sellingCloseDate) return;
    setSavingSelling(true);
    try {
      const alreadySelling = client.status === "selling";
      const matchingStage = pipelineStages.find((s) => s.name.toLowerCase() === "selling");
      const { data: { user } } = await supabase.auth.getUser();
      await clientsAPI.update(client.id, {
        status: "selling",
        pipeline_stage_id: matchingStage?.id ?? client.pipeline_stage_id,
        closing_probability: parseFloat(sellingProbability),
        expected_close_date: sellingCloseDate,
        ...(!alreadySelling ? { selling_at: new Date().toISOString(), selling_by: user?.id ?? null } : {}),
      });
      if (!alreadySelling) logStageHistory(client.id, client.status, "selling", user?.id ?? null);
      setClient({ ...client, status: "selling", closing_probability: parseFloat(sellingProbability), expected_close_date: sellingCloseDate, pipeline_stage_id: matchingStage?.id ?? client.pipeline_stage_id });
      projectsAPI.getAll().then((all: any[]) => setClientProjects(all.filter((p: any) => p.client_id === id))).catch(console.error);
      activityLogAPI.create({ client_id: client.id, action_type: alreadySelling ? "forecast_updated" : "status_changed", description: alreadySelling ? `Forecast updated — ${sellingProbability}% probability, est. close ${formatDate(sellingCloseDate)}` : `Moved to Selling — ${sellingProbability}% probability, est. close ${formatDate(sellingCloseDate)}` }).then(loadActivityLog).catch(() => {});
      toast.success("Moved to Selling");
      setSellingModalOpen(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to update status");
    } finally {
      setSavingSelling(false);
    }
  };

  const handleLeadSourceChange = async (leadSourceId: string) => {
    if (!client) return;
    try {
      await clientsAPI.update(client.id, { lead_source_id: leadSourceId });
      const selected = leadSources.find((ls) => ls.id === leadSourceId) ?? { id: leadSourceId, name: "" };
      setClient({ ...client, lead_source: selected, lead_source_id: leadSourceId });
      activityLogAPI.create({ client_id: client.id, action_type: "lead_source_changed", description: `Lead source changed to "${selected?.name ?? "unknown"}"` }).then(loadActivityLog).catch(() => {});
      toast.success("Lead source updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to update lead source");
    }
  };

  const handleContactAttempt = async () => {
    if (!client) return;
    try {
      setUpdating(true);
      await activityLogAPI.create({
        client_id: client.id,
        action_type: "contact_attempt",
        description: "Contact attempt — no response",
      });
      await loadActivityLog();
      toast.success("Contact attempt logged");
    } catch (err: any) {
      toast.error("Failed to log contact attempt");
    } finally {
      setUpdating(false);
    }
  };

  const handleMarkAsMet = async () => {
    if (!client) return;
    try {
      setUpdating(true);
      // Update clients table
      await clientsAPI.update(client.id, { appointment_met: true });
      setClient({ ...client, appointment_met: true });
      // Also mark the matching appointment row as met
      const clientApptDate = client.appointment_date?.split("T")[0];
      const matching = clientAppointments.find(
        (a) => a.appointment_date?.split("T")[0] === clientApptDate && !a.is_met
      );
      if (matching) {
        await appointmentsAPI.markAsMet(matching.id);
        setClientAppointments((prev) =>
          prev.map((a) => a.id === matching.id ? { ...a, is_met: true } : a)
        );
      }
      activityLogAPI.create({ client_id: client.id, action_type: "appointment_met", description: "Appointment marked as met" }).then(loadActivityLog).catch(() => {});
      toast.success("Appointment marked as met!");
    } catch (err: any) {
      toast.error(err.message || "Failed to update appointment");
    } finally {
      setUpdating(false);
    }
  };

  const handleOpenPortalDialog = async () => {
    setPortalDialogOpen(true);
    // Load existing active token for this client
    const { data } = await supabase
      .from("client_portal_tokens")
      .select("token")
      .eq("client_id", id)
      .eq("is_active", true)
      .maybeSingle();
    if (data?.token) setPortalToken(data.token);
  };

  const handleGeneratePortalToken = async () => {
    if (!id) return;
    setPortalGenerating(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await supabase.rpc("generate_portal_token", {
        p_client_id: id,
        p_created_by: user?.id ?? null,
      });
      if (error) throw new Error(error.message);
      // Also enable portal_enabled on the active project
      const proj = clientProjects[0];
      if (proj) {
        await supabase.from("projects").update({ portal_enabled: true }).eq("id", proj.id);
      }
      const generatedToken = data as string;
      setPortalToken(generatedToken);
      // Log to activity
      activityLogAPI.create({
        client_id: id!,
        action_type: "portal_link_generated",
        description: `Client portal link generated||URL: https://client.butlerconstruction.co/portal/${generatedToken}`,
      }).then(loadActivityLog).catch(() => {});
      toast.success("Portal link generated!");
    } catch (err: any) {
      toast.error(err.message ?? "Failed to generate link");
    } finally {
      setPortalGenerating(false);
    }
  };

  const handleCopyPortalLink = () => {
    if (!portalToken) return;
    const url = `https://client.butlerconstruction.co/portal/${portalToken}`;
    navigator.clipboard.writeText(url).then(() => {
      setPortalCopied(true);
      setTimeout(() => setPortalCopied(false), 2000);
    });
  };

  const handleSendPortalEmail = async () => {
    if (!client?.id || portalEmailSending) return;
    setPortalEmailSending(true);
    try {
      const trackingId = newTrackingId();
      const { error } = await supabase.functions.invoke("send-portal-notification", {
        body: { client_id: client.id, type: "portal_access", tracking_id: trackingId },
      });
      if (error) throw error;
      setPortalEmailSent(true);
      toast.success("Portal link sent to client!");
      setTimeout(() => setPortalEmailSent(false), 3000);
      activityLogAPI.create({
        client_id: id!,
        action_type: "portal_email_sent",
        description: "Portal access email sent to client",
        tracking_id: trackingId,
      }).then(loadActivityLog).catch(() => {});
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to send email");
    } finally {
      setPortalEmailSending(false);
    }
  };

  const buildPortalEmailPreviewHtml = () => {
    const firstName = client?.first_name ?? "Client";
    const portalUrl = portalToken ? `https://client.butlerconstruction.co/portal/${portalToken}` : "#";
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap" rel="stylesheet"/>
</head>
<body style="margin:0;padding:0;background:#F5F3EF;font-family:Inter,sans-serif;">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px;">
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-radius:6px 6px 0 0;overflow:hidden;"><tr>
      <td bgcolor="#0A0A0A" style="background:#0A0A0A;border-radius:6px 6px 0 0;padding:28px 32px;text-align:center;">
        <img src="https://yohhdvwifjgarnaxrbev.supabase.co/storage/v1/object/public/assets/ba-logo.png" alt="B&amp;A" height="56" style="height:56px;width:auto;display:block;margin:0 auto 14px auto;border:0;outline:none;"/>
        <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0;">Butler &amp; Associates Construction, Inc.</p>
      </td>
    </tr></table>
    <div style="height:2px;background:linear-gradient(90deg,#BB984D,#8A7040);"></div>
    <div style="background:#fff;border:1px solid #E8E4DC;border-top:none;border-radius:0 0 6px 6px;padding:32px;">
      <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0 0 10px 0;">Message from Butler &amp; Associates</p>
      <p style="font-family:Inter,sans-serif;font-size:14px;color:#3A3A38;line-height:1.7;margin:0 0 4px 0;">Hi ${firstName},</p>
      <p style="font-family:Inter,sans-serif;font-size:14px;color:#3A3A38;line-height:1.7;margin:0 0 20px 0;">Your project portal is ready. You can now view your project timeline, payment schedule, documents, and field updates — all in one place.</p>
      <div style="text-align:center;margin:28px 0;">
        <a href="${portalUrl}" style="display:inline-block;background:#0A0A0A;color:#BB984D;font-family:Inter,sans-serif;font-size:12px;font-weight:500;letter-spacing:0.1em;text-transform:uppercase;text-decoration:none;padding:12px 28px;border-radius:4px;">Open Your Project Portal →</a>
      </div>
      <p style="font-family:Inter,sans-serif;font-size:13px;color:#3A3A38;opacity:0.65;margin:0 0 24px 0;">You can return to this link at any time. Bookmark it for easy access.</p>
      <p style="font-family:Inter,sans-serif;font-size:12px;color:#3A3A38;opacity:0.65;margin:0;line-height:1.6;text-align:center;">Questions? Reply to this email or reach us at <a href="tel:2566174691" style="color:#BB984D;text-decoration:none;">(256) 617-4691</a>.</p>
    </div>
    <div style="text-align:center;padding:20px 0 0 0;">
      <p style="font-family:Inter,sans-serif;font-size:10px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:#BB984D;margin:0;">Butler &amp; Associates Construction, Inc.</p>
      <p style="font-family:Inter,sans-serif;font-size:11px;color:#3A3A38;opacity:0.55;margin:4px 0 0 0;">6275 University Drive NW, Suite 37-314 · Huntsville, AL 35806</p>
    </div>
  </div>
</body>
</html>`;
  };

  const buildStatementEmailHtml = (payments: typeof clientPayments) => {
    const firstName = client?.first_name ?? "Client";
    const totalAmount = payments.reduce((s, p) => s + (p.amount ?? 0), 0);
    const totalPaid   = payments.filter((p) => p.is_paid).reduce((s, p) => s + (p.amount ?? 0), 0);
    const fmt = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(v || 0);
    const fmtD = (d: string | null | undefined) => {
      if (!d) return "—";
      return new Date(d.includes("T") ? d : `${d}T00:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    };
    const rows = payments.map((p) => {
      const pct = totalAmount > 0 ? Math.round((p.amount / totalAmount) * 100) : 0;
      const statusColor = p.is_paid ? "#15803d" : "#92400e";
      const statusBg    = p.is_paid ? "#f0fdf4" : "#fffbeb";
      const statusLabel = p.is_paid ? `Paid${p.paid_date ? ` · ${fmtD(p.paid_date)}` : ""}` : "Pending";
      return `<tr>
        <td style="padding:10px 14px;font-family:Inter,sans-serif;font-size:13px;color:#3A3A38;border-bottom:1px solid #E8E4DC;">
          ${p.label}${p.is_deposit ? ' <span style="font-size:10px;background:#EFF6FF;color:#1D4ED8;padding:1px 6px;border-radius:10px;font-weight:500;">Deposit</span>' : ""}
        </td>
        <td style="padding:10px 14px;font-family:Inter,sans-serif;font-size:13px;color:#3A3A38;border-bottom:1px solid #E8E4DC;white-space:nowrap;">${pct}% · ${fmt(p.amount)}</td>
        <td style="padding:10px 14px;font-family:Inter,sans-serif;font-size:13px;color:#3A3A38;border-bottom:1px solid #E8E4DC;white-space:nowrap;">${fmtD(p.due_date)}</td>
        <td style="padding:10px 14px;font-family:Inter,sans-serif;font-size:12px;border-bottom:1px solid #E8E4DC;white-space:nowrap;">
          <span style="background:${statusBg};color:${statusColor};padding:2px 8px;border-radius:10px;font-weight:500;">${statusLabel}</span>
        </td>
      </tr>`;
    }).join("");

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap" rel="stylesheet"/>
</head>
<body style="margin:0;padding:0;background:#F5F3EF;font-family:Inter,sans-serif;">
  <div style="max-width:660px;margin:0 auto;padding:32px 16px;">
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-radius:6px 6px 0 0;overflow:hidden;"><tr>
      <td bgcolor="#0A0A0A" style="background:#0A0A0A;border-radius:6px 6px 0 0;padding:28px 32px;text-align:center;">
        <img src="https://yohhdvwifjgarnaxrbev.supabase.co/storage/v1/object/public/assets/ba-logo.png" alt="B&amp;A" height="56" style="height:56px;width:auto;display:block;margin:0 auto 14px auto;border:0;outline:none;"/>
        <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0;">Butler &amp; Associates Construction, Inc.</p>
      </td>
    </tr></table>
    <div style="height:2px;background:linear-gradient(90deg,#BB984D,#8A7040);"></div>
    <div style="background:#fff;border:1px solid #E8E4DC;border-top:none;border-radius:0 0 6px 6px;padding:32px;">
      <p style="font-family:Inter,sans-serif;font-size:9px;font-weight:500;letter-spacing:0.18em;text-transform:uppercase;color:#BB984D;margin:0 0 10px 0;">Investment Statement</p>
      <p style="font-family:Inter,sans-serif;font-size:14px;color:#3A3A38;line-height:1.7;margin:0 0 4px 0;">Hi ${firstName},</p>
      <p style="font-family:Inter,sans-serif;font-size:14px;color:#3A3A38;line-height:1.7;margin:0 0 24px 0;">Please find your payment schedule below. Don't hesitate to reach out if you have any questions.</p>
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #E8E4DC;border-radius:6px;overflow:hidden;">
        <thead>
          <tr style="background:#F5F3EF;">
            <th style="padding:10px 14px;font-family:Inter,sans-serif;font-size:11px;font-weight:500;letter-spacing:0.1em;text-transform:uppercase;color:#6B6B69;text-align:left;border-bottom:1px solid #E8E4DC;">Milestone</th>
            <th style="padding:10px 14px;font-family:Inter,sans-serif;font-size:11px;font-weight:500;letter-spacing:0.1em;text-transform:uppercase;color:#6B6B69;text-align:left;border-bottom:1px solid #E8E4DC;white-space:nowrap;">Amount</th>
            <th style="padding:10px 14px;font-family:Inter,sans-serif;font-size:11px;font-weight:500;letter-spacing:0.1em;text-transform:uppercase;color:#6B6B69;text-align:left;border-bottom:1px solid #E8E4DC;white-space:nowrap;">Due Date</th>
            <th style="padding:10px 14px;font-family:Inter,sans-serif;font-size:11px;font-weight:500;letter-spacing:0.1em;text-transform:uppercase;color:#6B6B69;text-align:left;border-bottom:1px solid #E8E4DC;">Status</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr style="background:#F5F3EF;">
            <td style="padding:12px 14px;font-family:Inter,sans-serif;font-size:13px;font-weight:600;color:#0A0A0A;" colspan="1">Total</td>
            <td style="padding:12px 14px;font-family:Inter,sans-serif;font-size:13px;font-weight:600;color:#0A0A0A;white-space:nowrap;" colspan="1">${fmt(totalAmount)}</td>
            <td style="padding:12px 14px;" colspan="1"></td>
            <td style="padding:12px 14px;font-family:Inter,sans-serif;font-size:12px;white-space:nowrap;">
              <span style="background:#f0fdf4;color:#15803d;padding:2px 8px;border-radius:10px;font-weight:500;">Paid: ${fmt(totalPaid)}</span>
            </td>
          </tr>
        </tfoot>
      </table>
      <p style="font-family:Inter,sans-serif;font-size:12px;color:#3A3A38;opacity:0.65;margin:24px 0 0 0;line-height:1.6;text-align:center;">Questions? Reply to this email or reach us at <a href="tel:2566174691" style="color:#BB984D;text-decoration:none;">(256) 617-4691</a>.</p>
    </div>
    <div style="text-align:center;padding:20px 0 0 0;">
      <p style="font-family:Inter,sans-serif;font-size:10px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:#BB984D;margin:0;">Butler &amp; Associates Construction, Inc.</p>
      <p style="font-family:Inter,sans-serif;font-size:11px;color:#3A3A38;opacity:0.55;margin:4px 0 0 0;">6275 University Drive NW, Suite 37-314 · Huntsville, AL 35806</p>
    </div>
  </div>
</body>
</html>`;
  };

  const handleSendStatementEmail = async () => {
    if (!client?.email || statementEmailSending) return;
    setStatementEmailSending(true);
    try {
      // Generate PDF and convert to base64 for attachment
      const result = await buildStatementPages();
      if (!result) throw new Error("Failed to generate PDF");
      const pdfBase64 = result.pdf.output("datauristring").split(",")[1];
      const clientFullName = `${client?.first_name ?? ""} ${client?.last_name ?? ""}`.trim();
      const filename = `Investment Statement ${clientFullName}.pdf`;

      const { error } = await supabase.functions.invoke("send-email", {
        body: {
          to: client.email,
          subject: `Your Investment Statement — Butler & Associates Construction`,
          html: buildStatementEmailHtml(clientPayments),
          cc: ["info@butlerconstruction.co"],
          attachments: [
            {
              content: pdfBase64,
              type: "application/pdf",
              filename,
              disposition: "attachment",
            },
          ],
        },
      });
      if (error) throw error;
      setStatementEmailSent(true);
      toast.success("Investment statement sent to client!");
      setTimeout(() => setStatementEmailSent(false), 3000);
      activityLogAPI.create({
        client_id: id!,
        action_type: "payment_statement_sent",
        description: "Payment investment statement sent to client via email",
      }).then(loadActivityLog).catch(() => {});
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to send statement");
    } finally {
      setStatementEmailSending(false);
    }
  };

  const handleMarkIndividualAsMet = async (apptId: string) => {
    try {
      await appointmentsAPI.markAsMet(apptId);
      setClientAppointments((prev) =>
        prev.map((a) => a.id === apptId ? { ...a, is_met: true, met_at: new Date().toISOString() } : a)
      );
      // If this appointment matches the client's current scheduled appointment, sync the client flag too
      const appt = clientAppointments.find((a) => a.id === apptId);
      if (appt && client && appt.appointment_date?.split("T")[0] === client.appointment_date?.split("T")[0]) {
        await clientsAPI.update(client.id, { appointment_met: true });
        setClient((prev: any) => prev ? { ...prev, appointment_met: true } : prev);
      }
      activityLogAPI.create({ client_id: client!.id, action_type: "appointment_met", description: "Appointment marked as met" }).then(loadActivityLog).catch(() => {});
      toast.success("Appointment marked as met!");
    } catch (err: any) {
      toast.error(err.message || "Failed to mark appointment as met");
    }
  };

  const handleAppointmentScheduled = async () => {
    if (!id) return;
    try {
      const [data, appts] = await Promise.all([
        clientsAPI.getById(id),
        appointmentsAPI.getByClient(id),
      ]);
      setClient(data);
      setClientAppointments(appts);
    } catch (err: any) {
      console.error("Failed to reload client:", err);
    }
  };
  
  if (loading) {
    return (
      <div className="p-4 space-y-4">
        {/* Header: back button + name/badge + actions button — matches real layout */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Skeleton className="h-9 w-20 rounded-lg" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-7 w-44" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
        {/* 3 tall info cards: Contact Info / Lead Info / Project Details */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <SkeletonInfoCard rows={5} />
          <SkeletonInfoCard rows={4} />
          <SkeletonInfoCard rows={5} />
        </div>
        <PageLoader title="Loading client profile…" description="Fetching contact info, proposals, appointments & project history" className="min-h-[6vh]" />
      </div>
    );
  }

  if (error || !client) {
    return (
      <div className="p-4">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold">Client not found</h2>
          <Link to="/clients">
            <Button className="mt-4">Back to Clients</Button>
          </Link>

        </div>
      </div>
    );
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case "active":
        return "bg-green-500";
      case "sold":
        return "bg-orange-500";
      case "prospect":
        return "bg-blue-500";
      case "scheduled":
        return "bg-indigo-500";
      case "selling":
        return "bg-yellow-500";
      case "completed":
        return "bg-purple-500";
      case "inactive":
        return "bg-gray-500";
      default:
        return "bg-gray-500";
    }
  };

  const getProjectStatusColor = (status: string) => {
    switch (status) {
      case "in_progress":
        return "bg-green-500";
      case "planning":
        return "bg-blue-500";
      case "completed":
        return "bg-purple-500";
      case "on_hold":
        return "bg-yellow-500";
      default:
        return "bg-gray-500";
    }
  };


  const formatDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return "—";
    const d = new Date(dateStr.includes("T") ? dateStr : `${dateStr}T00:00:00`);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  const toggleScope = async (value: string) => {
    const removing = selectedScopes.includes(value);
    const next = removing
      ? selectedScopes.filter((s) => s !== value)
      : [...selectedScopes, value];

    setSelectedScopes(next);

    try {
      await clientsAPI.update(id!, { scope_of_work: next });
      const scopeLabel = scopeOptions.find((o) => o.id === value)?.name ?? value;
      activityLogAPI.create({ client_id: id!, action_type: removing ? "scope_removed" : "scope_added", description: `Scope ${removing ? "removed" : "added"}: "${scopeLabel}"` }).then(loadActivityLog).catch(() => {});
    } catch {
      toast.error("Failed to save scope of work");
    }
  };

  const isReadOnlyCompleted = clientProjects[0]?.status === "completed" && (role === "project_manager" || role === "sales_rep");

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-20 bg-background border-b px-3 sm:px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <Link to={`/clients?stage=${client?.status ?? ""}`} className="shrink-0">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Back</span>
            </Button>
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-2xl font-bold leading-tight break-words">
                {`${client.first_name ?? ""} ${client.last_name ?? ""}`.trim() || client.company || "—"}
              </h1>
              <Badge className={getStatusColor(client.status)}>{client.status}</Badge>
            </div>
          </div>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className="shrink-0">
              Actions
              <ChevronDown className="h-4 w-4 ml-2" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 max-h-[calc(80vh-80px)] overflow-y-auto thin-scroll">
            <DropdownMenuLabel>Client Actions</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {can("can_schedule_appointments") && (
              <DropdownMenuItem onClick={() => setAppointmentDialogOpen(true)}>
                <Calendar className="h-4 w-4 mr-2" />
                Schedule Appointment
              </DropdownMenuItem>
            )}
            {client.status === "prospect" && (
              <DropdownMenuItem onClick={handleContactAttempt} disabled={updating}>
                <PhoneCall className="h-4 w-4 mr-2 text-amber-500" />
                Contact Attempt
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() => setEmailDialogOpen(true)}
            >
              <Send className="h-4 w-4 mr-2" />
              Send Email
            </DropdownMenuItem>
            {can("can_send_docusign") && (
              <DropdownMenuItem onClick={() => setDocusignDialogOpen(true)}>
                <FileSignature className="h-4 w-4 mr-2" />
                Send DocuSign
              </DropdownMenuItem>
            )}
            {["prospect", "selling"].includes(client.status) && can("can_update_forecast") && (
              <DropdownMenuItem
                onClick={() => {
                  setSellingProbability(client.closing_probability != null ? client.closing_probability.toString() : "40");
                  setSellingCloseDate(client.expected_close_date ?? "");
                  setSellingModalOpen(true);
                }}
              >
                <TrendingUp className="h-4 w-4 mr-2" />
                Update Forecast
              </DropdownMenuItem>
            )}
            {can("can_create_proposals") && (
              <Link to={`/clients/${client.id}/create-proposal`}>
                <DropdownMenuItem>
                  <FilePlus className="h-4 w-4 mr-2" />
                  Create Proposal
                </DropdownMenuItem>
              </Link>
            )}
            {["prospect", "scheduled", "selling"].includes(client.status) && can("can_manage_users") && (
              <DropdownMenuItem onClick={() => {
                setAssignRepId(client.sales_rep_id ?? clientProjects[0]?.sales_rep_id ?? "");
                usersAPI.getByRole("sales_rep").then(setAssignRepList).catch(() => {});
                setAssignRepOpen(true);
              }}>
                <UserCheck className="h-4 w-4 mr-2" />
                {client.sales_rep_id ? "Change / Unassign Sales Rep" : "Assign Sales Rep"}
              </DropdownMenuItem>
            )}
            {client.appointment_scheduled && !client.appointment_met && (
              <DropdownMenuItem onClick={handleMarkAsMet} disabled={updating}>
                <CheckCircle2 className="h-4 w-4 mr-2 text-green-600" />
                Mark Appointment as Met
              </DropdownMenuItem>
            )}
            {can("can_move_pipeline_stage") && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Move to Stage</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => handleStageClick('prospect', () => handleStatusChange('prospect'))}>
                  <MoveRight className="h-4 w-4 mr-2" />Prospect
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleStageClick('scheduled', () => {
                  const missing = [];
                  if (!client.first_name?.trim()) missing.push("first name");
                  if (!client.phone?.trim()) missing.push("phone");
                  if (!client.email?.trim()) missing.push("email");
                  if (!client.address?.trim()) missing.push("address");
                  if (missing.length > 0) { setScheduledGateOpen(true); return; }
                  handleStatusChange('scheduled');
                })}>
                  <MoveRight className="h-4 w-4 mr-2" />Scheduled
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleStageClick('selling', () => {
                  if (clientAppointments.length === 0) { setSellingGateOpen(true); return; }
                  setSellingProbability(""); setSellingCloseDate(""); setSellingModalOpen(true);
                })}>
                  <MoveRight className="h-4 w-4 mr-2" />Selling
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleStageClick('sold', () => setSoldModalOpen(true))}>
                  <MoveRight className="h-4 w-4 mr-2" />Sold
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleStageClick('active', () => setActiveModalOpen(true))}>
                  <MoveRight className="h-4 w-4 mr-2" />Active
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCompletedModalOpen(true)}>
                  <MoveRight className="h-4 w-4 mr-2" />Completed
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            {can("can_discard_clients") && (
              <DropdownMenuItem
                onClick={() => setDiscardOpen(true)}
                className="text-destructive focus:text-destructive"
              >
                <Archive className="h-4 w-4 mr-2" />
                Discard Client
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="p-4 space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="min-h-[300px] flex flex-col">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">Contact Information</CardTitle>
              {client.status === "prospect" && contactAttemptCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-700 border border-amber-200 px-2 py-0.5 text-xs font-semibold">
                  <PhoneCall className="h-3 w-3" />
                  {contactAttemptCount} attempt{contactAttemptCount !== 1 ? "s" : ""}
                </span>
              )}
            </div>
            {can("can_edit_clients") && (
              <Button variant="ghost" size="sm" className="text-xs" onClick={() => {
                setClientForm({
                  first_name: client.first_name ?? "",
                  last_name: client.last_name ?? "",
                  company: client.company ?? "",
                  email: client.email ?? "",
                  additional_emails: client.additional_emails ?? "",
                  phone: client.phone ?? "",
                  address: client.address ?? "",
                  city: client.city ?? "",
                  state: client.state ?? "",
                  zip: client.zip ?? "",
                });
                setEditClientOpen(true);
              }}>
                Edit
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start gap-3">
              <Mail className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">Email</div>
                <div className="text-sm text-muted-foreground">{client.email || "—"}</div>
                {client.additional_emails && <div className="text-xs text-muted-foreground break-all">+ {client.additional_emails}</div>}
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Phone className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">Phone</div>
                <div className="text-sm text-muted-foreground">{client.phone || "—"}</div>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div className="flex-1">
                <div className="text-sm font-medium">Address</div>
                <div className="text-sm text-muted-foreground">
                  {[client.address, client.city, client.state, client.zip].filter(Boolean).join(", ") || "—"}
                </div>
                {(client.address || client.city) && (
                  <button
                    type="button"
                    onClick={() => setMapOpen(true)}
                    className="inline-flex items-center gap-1 mt-1.5 text-xs font-medium text-primary"
                  >
                    <MapPin className="h-3 w-3" />
                    View Map
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Calendar className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">Client Since</div>
                <div className="text-sm text-muted-foreground">{formatDate(client.created_at)}</div>
              </div>
            </div>

            {/* Payment Reminder Toggles */}
            <div className="border-t pt-3 mt-1 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {client.payment_reminders_enabled !== false ? (
                    <Bell className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <BellOff className="h-4 w-4 text-muted-foreground" />
                  )}
                  <div>
                    <div className="text-sm font-medium">Payment Reminders</div>
                    <div className="text-xs text-muted-foreground">SMS + email 1 &amp; 3 days before due</div>
                  </div>
                </div>
                <Switch
                  checked={client.payment_reminders_enabled !== false}
                  onCheckedChange={async (val) => {
                    await clientsAPI.update(client.id, { payment_reminders_enabled: val });
                    setClient((prev: any) => ({ ...prev, payment_reminders_enabled: val }));
                  }}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <MessageSquareOff className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <div className="text-sm font-medium">SMS Opt-Out</div>
                    <div className="text-xs text-muted-foreground">Client requested no SMS</div>
                  </div>
                </div>
                <Switch
                  checked={!!client.sms_opt_out}
                  onCheckedChange={async (val) => {
                    await clientsAPI.update(client.id, { sms_opt_out: val });
                    setClient((prev: any) => ({ ...prev, sms_opt_out: val }));
                  }}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Lead Information — moved to top row */}
        <Card className="min-h-[300px] flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Lead Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <div className="text-sm font-medium mb-1">Lead Source</div>
              <Select
                value={client.lead_source_id || client.lead_source?.id || ""}
                onValueChange={handleLeadSourceChange}
              >
                <SelectTrigger className="h-8 text-sm">
                  <SelectValue placeholder="Select lead source" />
                </SelectTrigger>
                <SelectContent>
                  {leadSources.map((ls) => (
                    <SelectItem key={ls.id} value={ls.id}>{ls.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {client.lead_form_data?.attribution?.channel && (
              <div>
                <div className="text-sm font-medium mb-1">How They Found Us</div>
                <dl className="space-y-0.5 text-xs">
                  {([
                    ["Channel", client.lead_form_data.attribution.channel],
                    ["Campaign", client.lead_form_data.attribution.campaign],
                    ["Ad set", client.lead_form_data.attribution.ad_set],
                    ["Ad", client.lead_form_data.attribution.ad],
                    ["Keyword", client.lead_form_data.attribution.keyword],
                    ["First page", client.lead_form_data.attribution.landing_page === "/" ? "Home page" : client.lead_form_data.attribution.landing_page],
                    ["Form", client.lead_form_data.source_form],
                  ] as [string, string | undefined][]).filter(([, v]) => v).map(([label, value]) => (
                    <div key={label} className="flex gap-2">
                      <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
                      <dd className="min-w-0 break-words">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            {client.sales_rep_id && (
              <div>
                <div className="text-sm font-medium mb-1">Sales Rep</div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-muted-foreground">
                    {client.sales_rep
                      ? `${client.sales_rep.first_name ?? ""} ${client.sales_rep.last_name ?? ""}`.trim()
                      : "Assigned"}
                  </span>
                  {client.sales_rep?.is_active === false && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 font-medium">Inactive</span>}
                  {client.sales_rep?.commission_rate != null && (
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${client.sales_rep.commission_rate === 0 ? "border-red-300 bg-red-50 text-red-700" : "border-green-300 bg-green-50 text-green-700"}`}>
                      {client.sales_rep.commission_rate}% commission
                    </span>
                  )}
                </div>
              </div>
            )}
            <div>
              <div className="flex items-center justify-between mb-1">
                <div className="text-sm font-medium">Appointment</div>
                {clientAppointments.length > 0 && can("can_schedule_appointments") && (
                  <button
                    onClick={() => setAppointmentDialogOpen(true)}
                    className="px-2 py-0.5 bg-black text-white text-[11px] font-medium rounded hover:bg-black/80 transition-colors"
                  >
                    + Schedule
                  </button>
                )}
              </div>
              {clientAppointments.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-5 gap-2 text-center rounded-lg border border-dashed">
                  <Calendar className="h-7 w-7 text-muted-foreground/40" />
                  <p className="text-xs text-muted-foreground">No appointment scheduled</p>
                  {can("can_schedule_appointments") && (
                    <button
                      onClick={() => setAppointmentDialogOpen(true)}
                      className="px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors"
                    >
                      Schedule Appointment
                    </button>
                  )}
                </div>
              ) : (() => {
                const latest = clientAppointments[0];
                const dateLabel = latest.appointment_date
                  ? parseApptDate(latest.appointment_date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
                  : "—";
                const timeRange = [latest.appointment_time, latest.end_time].filter(Boolean).map(formatApptTime).join(" – ");
                const isPast = latest.appointment_date ? parseApptDate(latest.appointment_date) < new Date() : false;
                return (
                  <div className="space-y-2">
                    <div>
                      <p className="text-sm font-semibold">{latest.title || "Appointment"}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {dateLabel}{timeRange ? ` · ${timeRange}` : ""}
                      </p>
                    </div>
                    {latest.is_met ? (
                      <Badge className="bg-green-500 text-white text-[10px] px-2">Met</Badge>
                    ) : isPast ? (
                      <Badge className="bg-amber-500 text-white text-[10px] px-2">Pending Update</Badge>
                    ) : (
                      <Badge className="bg-blue-500 text-white text-[10px] px-2">Scheduled</Badge>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {/* {latest.google_meet_link && (
                        <a href={latest.google_meet_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-md transition-colors no-underline">
                          <Video className="h-3 w-3" />Join Google Meet
                        </a>
                      )} */}
                      {!latest.is_met && (
                        <button
                          onClick={() => handleMarkIndividualAsMet(latest.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 bg-green-50 hover:bg-green-100 border border-green-200 px-2.5 py-1 rounded-md transition-colors"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Mark as Met
                        </button>
                      )}
                      {!latest.is_met && can("can_schedule_appointments") && (
                        <button
                          onClick={() => setRescheduleTarget(latest)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-md transition-colors"
                        >
                          <Calendar className="h-3 w-3" />
                          Reschedule
                        </button>
                      )}
                    </div>
                    <div className="flex justify-end">
                      <button
                        onClick={() => setAppointmentHistoryOpen(true)}
                        className="text-xs text-primary font-medium hover:opacity-70 transition-opacity flex items-center gap-1"
                      >
                        History ({clientAppointments.length})
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
            {(client as any).auto_reply_sent_at && (
              <div className="pt-2 border-t">
                <div className="text-xs text-muted-foreground">
                  Auto-Reply Email Sent at: {new Date((client as any).auto_reply_sent_at).toLocaleString("en-US", {
                    month: "short", day: "numeric", year: "numeric",
                    hour: "numeric", minute: "2-digit",
                  })} by System
                </div>
              </div>
            )}
            {client.last_contact_date && (
              <div>
                <div className="text-sm font-medium">Last Contact</div>
                <div className="text-sm text-muted-foreground mt-1">{formatDate(client.last_contact_date)}</div>
              </div>
            )}
            {client.next_follow_up_date && (
              <div>
                <div className="text-sm font-medium">Next Follow-up</div>
                <div className="text-sm text-muted-foreground mt-1">{formatDate(client.next_follow_up_date)}</div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Project Details — moved to top row */}
        <Card className="min-h-[300px] flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Project Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* <div className="space-y-2">
              <Label className="text-sm font-medium">Scope of Work</Label>
              {(() => {
                const SCOPE_OPTIONS = [
                  { value: "concrete-driveway", label: "Concrete (Driveway, Walkway, Patio)" },
                  { value: "outdoor-kitchen",   label: "Outdoor Kitchen" },
                  { value: "pergola-pavilion",  label: "Pergola/Pavilion" },
                  { value: "landscaping",       label: "Landscaping" },
                  { value: "drainage",          label: "Drainage" },
                  { value: "pool-deck",         label: "Pool Deck" },
                  { value: "retaining-wall",    label: "Retaining Wall" },
                  { value: "fire-pit",          label: "Fire Pit/Fireplace" },
                  { value: "deck",              label: "Deck/Patio Cover" },
                  { value: "fencing",           label: "Fencing" },
                  { value: "lighting",          label: "Outdoor Lighting" },
                  { value: "irrigation",        label: "Irrigation System" },
                ];
                const toggleScope = async (value: string) => {
                  const removing = selectedScopes.includes(value);
                  const next = removing
                    ? selectedScopes.filter((s) => s !== value)
                    : [...selectedScopes, value];
                  setSelectedScopes(next);
                  try {
                    await clientsAPI.update(id!, { scope_of_work: next });
                    const scopeLabel = SCOPE_OPTIONS.find((o) => o.value === value)?.label ?? value;
                    activityLogAPI.create({ client_id: id!, action_type: removing ? "scope_removed" : "scope_added", description: `Scope ${removing ? "removed" : "added"}: "${scopeLabel}"` }).then(loadActivityLog).catch(() => {});
                  } catch { toast.error("Failed to save scope of work"); }
                };
                return (
                  <div className="space-y-2">
                    <Popover open={scopePopoverOpen} onOpenChange={setScopePopoverOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm hover:bg-accent/30 transition-colors"
                        >
                          <span className="text-muted-foreground">
                            {selectedScopes.length === 0 ? "Select scope of work" : "Add or remove scopes..."}
                          </span>
                          <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0 ml-2" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent side="bottom" align="start" sideOffset={4} avoidCollisions={false} className="w-72 p-2">
                        <div className="space-y-1 max-h-60 overflow-y-auto thin-scroll">
                          {SCOPE_OPTIONS.map((opt) => (
                            <label key={opt.value} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-accent/40 cursor-pointer text-sm">
                              <Checkbox checked={selectedScopes.includes(opt.value)} onCheckedChange={() => toggleScope(opt.value)} />
                              {opt.label}
                            </label>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                    {selectedScopes.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedScopes.map((s) => {
                          const label = SCOPE_OPTIONS.find((o) => o.value === s)?.label;
                          return (
                            <Badge key={s} variant="secondary" className="text-xs flex items-center gap-1 pr-1">
                              {label}
                              <button type="button" onClick={() => toggleScope(s)} className="ml-0.5 hover:text-destructive rounded-full">
                                <X className="h-3 w-3" />
                              </button>
                            </Badge>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div> */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">Scope of Work</Label>

              <div className="space-y-2">
                <Popover open={scopePopoverOpen} onOpenChange={setScopePopoverOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm hover:bg-accent/30 transition-colors"
                    >
                      <span className="text-muted-foreground">
                        {selectedScopes.length === 0
                          ? "Select scope of work"
                          : "Add or remove scopes..."}
                      </span>
                      <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0 ml-2" />
                    </button>
                  </PopoverTrigger>

                  <PopoverContent
                    side="bottom"
                    align="start"
                    sideOffset={4}
                    avoidCollisions={false}
                    className="w-[var(--radix-popover-trigger-width)] p-2"
                  >
                    <div className="space-y-1 max-h-60 overflow-y-auto thin-scroll">
                      {scopeOptions.length === 0 ? (
                        <p className="text-sm text-muted-foreground px-2 py-1">
                          Loading...
                        </p>
                      ) : (
                        scopeOptions.map((opt: any) => (
                          <label
                            key={opt.id}
                            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-accent/40 cursor-pointer text-sm"
                          >
                            <Checkbox
                              checked={selectedScopes.includes(opt.id)}
                              onCheckedChange={() => toggleScope(opt.id)}
                            />
                            {opt.name}
                          </label>
                        ))
                      )}
                    </div>
                  </PopoverContent>
                </Popover>

                {/* Selected badges */}
                {selectedScopes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedScopes.map((s: string) => {
                      const label = scopeOptions.find((o: any) => o.id === s)?.name;

                      return (
                        <Badge
                          key={s}
                          variant="secondary"
                          className="text-xs flex items-center gap-1 pr-1"
                        >
                          {label || s}
                          <button
                            type="button"
                            onClick={() => toggleScope(s)}
                            className="ml-0.5 hover:text-destructive rounded-full"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <div className="pt-2 space-y-1">
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="call-811"
                    checked={!!client.call_811_completed_at}
                    disabled={!can("can_confirm_811")}
                    onCheckedChange={() => {
                      if (!can("can_confirm_811")) return;
                      if (!client.call_811_completed_at) {
                        setCall811Date(new Date().toISOString().split("T")[0]);
                        setCall811Time(new Date().toTimeString().slice(0, 5));
                        setCall811Open(true);
                      }
                    }}
                  />
                  <Label htmlFor="call-811" className="text-sm font-medium cursor-pointer flex items-center gap-2">
                    <PhoneCall className="h-4 w-4 text-muted-foreground" />
                    Call 811?
                    {client.call_811_completed_at && (
                      <Badge className="text-[10px] bg-green-100 text-green-700 border-green-200 ml-1">
                        Satisfied
                      </Badge>
                    )}
                  </Label>
                </div>
                {client.call_811_completed_at ? (
                  <p className="text-xs text-green-700 pl-6">
                    Called on {new Date(client.call_811_completed_at).toLocaleString("en-US", {
                      month: "short", day: "numeric", year: "numeric",
                      hour: "numeric", minute: "2-digit",
                    })}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground pl-6">Call before you dig for utility location services</p>
                )}
              </div>

              {/* Intake Form */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">Intake Form</span>
                  {client.intake_form_completed ? (
                    <Badge className="text-[10px] bg-green-100 text-green-700 border-green-200">Completed</Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] text-muted-foreground">Incomplete</Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {client.intake_form_completed && (
                    <button
                      type="button"
                      onClick={() => setIntakeViewOpen(true)}
                      className="text-xs text-primary hover:opacity-75 font-medium"
                    >
                      View
                    </button>
                  )}
                  {!client.intake_form_completed && (
                    <button
                      type="button"
                      onClick={() => { setIntakeData(client?.intake_form_data ?? INTAKE_EMPTY); setIntakeOpen(true); }}
                      className="text-xs text-primary hover:opacity-75 font-medium"
                    >
                      Mark Complete
                    </button>
                  )}
                  {client.intake_form_completed && (
                    <button
                      type="button"
                      onClick={() => setIntakeUndoOpen(true)}
                      className="text-xs text-muted-foreground hover:text-destructive font-medium"
                    >
                      Undo
                    </button>
                  )}
                </div>
              </div>
              {client.intake_form_completed_at && (
                <p className="text-xs text-green-700 pl-6">
                  Completed {new Date(client.intake_form_completed_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </p>
              )}
          </CardContent>
        </Card>

      </div>

      {/* DocuSign + Revenue row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* DocuSign — compact */}
        <Card className="flex flex-col min-h-[240px]">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2 text-muted-foreground font-medium">
              <FileSignature className="h-4 w-4" />
              DocuSign
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 flex-1 flex flex-col justify-center">
            {client.docusign_status === "completed" ? (
              <div className="flex flex-col items-center justify-center py-3 gap-2 text-center">
                <CheckCircle2 className="h-8 w-8 text-green-500" />
                <Badge className="bg-green-600 flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Signed
                </Badge>
                {client.docusign_completed_date && (
                  <span className="text-xs text-muted-foreground">{formatDate(client.docusign_completed_date)}</span>
                )}
              </div>
            ) : client.docusign_status === "preparing" ? (
              <div className="flex flex-col items-center justify-center py-3 gap-2 text-center">
                <FileSignature className="h-8 w-8 text-blue-400" />
                <Badge className="bg-blue-500 flex items-center gap-1">
                  <Clock className="h-3 w-3" /> Review Pending
                </Badge>
                <span className="text-xs text-muted-foreground">Click Send in DocuSign tab to continue</span>
                <button
                  onClick={openSenderView}
                  disabled={openingContractorSigning}
                  className="mt-1 px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                >
                  {openingContractorSigning ? (
                    <><span className="animate-spin inline-block h-3 w-3 border border-current border-t-transparent rounded-full" /> Opening...</>
                  ) : (
                    <><FileSignature className="h-3 w-3" /> Back to Review</>
                  )}
                </button>
              </div>
            ) : client.docusign_status === "sent_to_client" ? (
              <div className="flex flex-col items-center justify-center py-3 gap-2 text-center">
                <Clock className="h-8 w-8 text-orange-400" />
                <Badge className="bg-orange-500 flex items-center gap-1">
                  <Clock className="h-3 w-3" /> Awaiting Signature
                </Badge>
                {client.docusign_sent_date && (
                  <span className="text-xs text-muted-foreground">Sent {formatDate(client.docusign_sent_date)}</span>
                )}
                <button
                  onClick={refreshDocusignStatus}
                  disabled={refreshingDocusign}
                  className="mt-1 px-3 py-1.5 border border-slate-200 text-xs font-medium rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                >
                  {refreshingDocusign ? (
                    <><span className="animate-spin inline-block h-3 w-3 border border-current border-t-transparent rounded-full" /> Checking...</>
                  ) : (
                    <><svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg> Refresh Status</>
                  )}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-3 gap-2 text-center">
                <FileSignature className="h-8 w-8 text-muted-foreground/40" />
                <p className="text-xs font-medium text-muted-foreground">No contract sent yet</p>
                <button
                  onClick={() => setDocusignDialogOpen(true)}
                  className="mt-1 px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors"
                >
                  Send DocuSign
                </button>
              </div>
            )}

            {/* Certificate of Completion — only after the contract is signed */}
            {client.docusign_status === "completed" && (
              <div className="mt-4 pt-4 border-t">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2 text-center">Certificate of Completion</p>
                {client.cert_docusign_status === "completed" ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <CheckCircle2 className="h-8 w-8 text-green-500" />
                    <Badge className="bg-green-600 flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Signed
                    </Badge>
                    {client.cert_docusign_completed_date && (
                      <span className="text-xs text-muted-foreground">{formatDate(client.cert_docusign_completed_date)}</span>
                    )}
                  </div>
                ) : client.cert_docusign_status === "preparing" ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <FileSignature className="h-8 w-8 text-blue-400" />
                    <Badge className="bg-blue-500 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Review Pending
                    </Badge>
                    <span className="text-xs text-muted-foreground">Click Send in DocuSign tab to continue</span>
                    <button
                      onClick={openCertSenderView}
                      disabled={openingCertSigning}
                      className="mt-1 px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                    >
                      {openingCertSigning ? (
                        <><span className="animate-spin inline-block h-3 w-3 border border-current border-t-transparent rounded-full" /> Opening...</>
                      ) : (
                        <><FileSignature className="h-3 w-3" /> Back to Review</>
                      )}
                    </button>
                  </div>
                ) : client.cert_docusign_status === "sent_to_client" ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <Clock className="h-8 w-8 text-orange-400" />
                    <Badge className="bg-orange-500 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Awaiting Signature
                    </Badge>
                    {client.cert_docusign_sent_date && (
                      <span className="text-xs text-muted-foreground">Sent {formatDate(client.cert_docusign_sent_date)}</span>
                    )}
                    <button
                      onClick={refreshCertDocusignStatus}
                      disabled={refreshingCertDocusign}
                      className="mt-1 px-3 py-1.5 border border-slate-200 text-xs font-medium rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                    >
                      {refreshingCertDocusign ? (
                        <><span className="animate-spin inline-block h-3 w-3 border border-current border-t-transparent rounded-full" /> Checking...</>
                      ) : (
                        <><svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg> Refresh Status</>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <FileSignature className="h-8 w-8 text-muted-foreground/40" />
                    <p className="text-xs font-medium text-muted-foreground">No certificate sent yet</p>
                    <button
                      onClick={() => setCertDocusignDialogOpen(true)}
                      className="mt-1 px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors"
                    >
                      Send Certificate of Completion
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Subcontractor Agreement — Butler↔foreman doc, available once the job hits Sold (per Jonathan) */}
            {["sold", "active", "completed"].includes(client.status) && clientProjects.length > 0 && (
              <div className="mt-4 pt-4 border-t">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2 text-center">Subcontractor Agreement</p>
                {client.sub_docusign_status === "completed" ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <CheckCircle2 className="h-8 w-8 text-green-500" />
                    <Badge className="bg-green-600 flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Signed
                    </Badge>
                    {client.sub_docusign_completed_date && (
                      <span className="text-xs text-muted-foreground">{formatDate(client.sub_docusign_completed_date)}</span>
                    )}
                  </div>
                ) : client.sub_docusign_status === "preparing" ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <FileSignature className="h-8 w-8 text-blue-400" />
                    <Badge className="bg-blue-500 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Review Pending
                    </Badge>
                    <span className="text-xs text-muted-foreground">Click Send in DocuSign tab to continue</span>
                    <button
                      onClick={openSubSenderView}
                      disabled={openingSubSigning}
                      className="mt-1 px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                    >
                      {openingSubSigning ? (
                        <><span className="animate-spin inline-block h-3 w-3 border border-current border-t-transparent rounded-full" /> Opening...</>
                      ) : (
                        <><FileSignature className="h-3 w-3" /> Back to Review</>
                      )}
                    </button>
                  </div>
                ) : client.sub_docusign_status === "sent_to_client" ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <Clock className="h-8 w-8 text-orange-400" />
                    <Badge className="bg-orange-500 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Awaiting Signature
                    </Badge>
                    {client.sub_docusign_sent_date && (
                      <span className="text-xs text-muted-foreground">Sent {formatDate(client.sub_docusign_sent_date)}</span>
                    )}
                    <button
                      onClick={refreshSubDocusignStatus}
                      disabled={refreshingSubDocusign}
                      className="mt-1 px-3 py-1.5 border border-slate-200 text-xs font-medium rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50 flex items-center gap-1.5"
                    >
                      {refreshingSubDocusign ? (
                        <><span className="animate-spin inline-block h-3 w-3 border border-current border-t-transparent rounded-full" /> Checking...</>
                      ) : (
                        <><svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg> Refresh Status</>
                      )}
                    </button>
                  </div>
                ) : clientProjects[0]?.foremanId ? (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <FileSignature className="h-8 w-8 text-muted-foreground/40" />
                    <p className="text-xs font-medium text-muted-foreground">No agreement sent yet</p>
                    <span className="text-[11px] text-muted-foreground">Foreman: {clientProjects[0]?.foremanName || "—"}</span>
                    <button
                      onClick={() => setSubDocusignDialogOpen(true)}
                      className="mt-1 px-3 py-1.5 bg-black text-white text-xs font-medium rounded-md hover:bg-black/80 transition-colors"
                    >
                      Send Subcontractor Agreement
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-2 gap-2 text-center">
                    <FileSignature className="h-8 w-8 text-muted-foreground/40" />
                    <p className="text-xs font-medium text-muted-foreground">Assign a foreman to this project first</p>
                    <span className="text-[11px] text-muted-foreground">The foreman is the signer on the Subcontractor Agreement.</span>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Revenue & Forecast */}
        <Card className="lg:col-span-2 flex flex-col min-h-[240px]">
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-base">
              {["active", "completed"].includes(client.status) ? "Project Financials" : "Revenue & Forecast"}
            </CardTitle>
            {!clientProposals.some((p) => p.status === "accepted") && (
              <Link to={`/clients/${client.id}/create-proposal`}>
                <Button size="sm" variant="outline" className="h-8 text-xs"><FilePlus className="h-3.5 w-3.5 mr-1.5" />New Proposal</Button>
              </Link>
            )}
          </CardHeader>
          <CardContent className="pt-0">
            {["active", "completed"].includes(client.status) ? (() => {
              const acceptedProposal = clientProposals.find((p) => p.status === "accepted");
              const totalValue = clientProjects[0]?.totalValue || acceptedProposal?.total || 0;
              // Use same live source as project info card (gpHealthData auto-loads on page for active/sold/completed)
              const _d = gpHealthData[clientProjects[0]?.id];
              // Projected GP — tracks real numbers continuously (Jonathan, Sep 29 2026: this
              // needs to reflect an overage immediately, not stay pinned to the budget until
              // closeout). See computeProjectedGP for the full history of this field.
              const projFin = computeProjectedFinancials(_d, clientProjects[0]);
              const grossProfit = projFin.gp;
              // GP is measured on revenue = contract value minus sales tax (Jonathan, Oct 14 2026)
              const gpBase = _d ? projFin.revenue : totalValue;
              const cost = grossProfit < gpBase ? gpBase - grossProfit : (clientProjects[0]?.totalCosts ?? 0);
              const margin = gpBase > 0 ? (grossProfit / gpBase) * 100 : (clientProjects[0]?.profitMargin ?? 0);
              const pmProfileId = clientProjects[0]?.project_manager_id ?? null;
              const repProfileId = clientProjects[0]?.sales_rep_id ?? null;
              // Fall back to client's sales rep ONLY when no project row exists yet at all.
              // Once a project exists, project.sales_rep_id is the sole source of truth — even
              // when null (explicitly removed) — so a removed rep never reappears here. See
              // [[project_crmba_sales_rep_pm_removal]] for why this matters.
              const clientSalesRep = (client as any).sales_rep;
              const hasProject = !!clientProjects[0];
              const { pmRate: pmLiveRate, salesRepRate } = resolveEffectiveCommissionRates({
                project: hasProject
                  ? { pmCommissionRate: clientProjects[0]?.pmCommissionRate, salesRepCommissionRate: clientProjects[0]?.salesRepCommissionRate }
                  : null,
                clientSalesRepId: client.sales_rep_id ?? null,
                clientSalesRepCommissionRate: clientSalesRep?.commission_rate ?? null,
              });
              // commission figures all come from calcJobCommissionOwed (financials.ts) — one formula for every screen
              const commission = pmProfileId ? calcJobCommissionOwed({ role: "pm", ratePct: pmLiveRate, liveGP: grossProfit, override: clientProjects[0]?.commission_override_total ?? null }) : 0;
              // Sales rep commission on proposal subtotal (pre-BAD/tax), not GP — per Jonathan Aug 12
              const proposalSubtotalDonut = acceptedProposal?.subtotal ?? totalValue;
              const salesRepCommission = calcJobCommissionOwed({
                role: "rep", ratePct: salesRepRate, status: clientProjects[0]?.status, completedAt: clientProjects[0]?.completed_at, storedGP: clientProjects[0]?.grossProfit,
                subtotal: proposalSubtotalDonut, override: clientProjects[0]?.commission_override_total ?? null,
              });
              const salesRepName = clientProjects[0]?.salesRepName
                || (!hasProject && client.sales_rep_id
                    ? `${clientSalesRep?.first_name ?? ""} ${clientSalesRep?.last_name ?? ""}`.trim()
                    : "");
              const projectedSalesRepCommission = salesRepCommission;

              // Sales rep commission from actual payment records — shown when rate isn't configured
              const salesRepId = hasProject ? ((clientProjects[0] as any)?.sales_rep_id ?? null) : (client.sales_rep_id ?? null);
              const salesRepCommFromPayments = projectCommPayments
                .filter((c: any) => salesRepId && c.profile_id === salesRepId)
                .reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0);
              const salesRepCommPaidFromPayments = projectCommPayments
                .filter((c: any) => salesRepId && c.profile_id === salesRepId && c.status === "processed")
                .reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0);
              const effectiveSalesRepComm = salesRepCommission > 0 ? salesRepCommission : salesRepCommFromPayments;
              const donutData = totalValue > 0
                ? [
                    { name: "Cost", value: cost < 0 ? 0 : cost },
                    { name: "Gross Profit", value: grossProfit < 0 ? 0 : grossProfit },
                  ]
                : [{ name: "No data", value: 1 }];
              const COLORS = totalValue > 0 ? ["#e2e8f0", "#16a34a"] : ["#f1f5f9"];
              return (
                <div className="flex items-center gap-4">
                  {/* Donut — hidden from sales reps (reveals GP%) */}
                  {role !== "sales_rep" && (
                  <div className="relative shrink-0" style={{ width: 120, height: 120 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={donutData}
                          cx="50%"
                          cy="50%"
                          innerRadius={40}
                          outerRadius={56}
                          startAngle={90}
                          endAngle={-270}
                          dataKey="value"
                          strokeWidth={0}
                        >
                          {donutData.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <RechartsTooltip
                          formatter={(v: number) => formatCurrency(v)}
                          contentStyle={{ fontSize: 11, borderRadius: 6, border: "1px solid #e2e8f0" }}
                          wrapperStyle={{ zIndex: 20 }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none" style={{ zIndex: 1 }}>
                      <span className="text-xs font-bold leading-none">{margin.toFixed(1)}%</span>
                      <span className="text-[9px] text-muted-foreground leading-none mt-0.5">GP</span>
                    </div>
                  </div>
                  )}
                  {/* Stats */}
                  <div className="flex-1 space-y-2.5 min-w-0">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Contract Value</div>
                      <div className="text-lg font-bold text-green-600 leading-tight">{formatCurrency(totalValue)}</div>
                    </div>
                    {role !== "sales_rep" && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Gross Profit</div>
                        {role === "project_manager"
                          ? <div className="text-sm font-semibold text-green-600">{(margin ?? 0).toFixed(1)}% GP</div>
                          : <div className="text-sm font-semibold text-green-600">{formatCurrency(grossProfit)}</div>
                        }
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Total Cost</div>
                        <div className="text-sm font-semibold text-slate-600">{formatCurrency(cost > 0 ? cost : 0)}</div>
                      </div>
                    </div>
                    )}
                    {commission > 0 && role !== "sales_rep" && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">PM Commission</div>
                        <div className="text-sm font-semibold text-blue-600">{formatCurrency(commission)}</div>
                      </div>
                    )}
                    {(salesRepName || effectiveSalesRepComm > 0) && role !== "project_manager" && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Sales Rep Commission</div>
                        <div className="text-sm font-semibold text-purple-600">
                          {formatCurrency(effectiveSalesRepComm)}
                        </div>
                        {salesRepCommPaidFromPayments > 0 && salesRepCommPaidFromPayments < effectiveSalesRepComm && (
                          <div className="text-[10px] text-muted-foreground">{formatCurrency(salesRepCommPaidFromPayments)} paid so far</div>
                        )}
                      </div>
                    )}
                    {role !== "sales_rep" && grossProfit > 0 && (commission > 0 || effectiveSalesRepComm > 0) && (
                      <div className="pt-1 border-t">
                        <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Net Profit</div>
                        <div className="text-sm font-semibold text-orange-600">{formatCurrency(Math.max(0, grossProfit - commission - effectiveSalesRepComm))}</div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })() : (
              /* Pre-sale — radial gauge + forecast fields */
              (() => {
                const latestProposal = clientProposals.find((p) => p.status === "accepted")
                  ?? [...clientProposals].filter((p) => p.status !== "declined" && p.status !== "voided").sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
                const projectedValue = latestProposal?.total ?? client.projected_value;
                const isSelling = client.status === "selling";
                const hasData = projectedValue || (isSelling && (client.closing_probability || client.expected_close_date));
                return (
                  !hasData ? (
                    <div className="flex flex-col items-center justify-center py-6 gap-2 text-center">
                      <TrendingUp className="h-8 w-8 text-muted-foreground/40" />
                      <p className="text-xs font-medium text-muted-foreground">No revenue data recorded</p>
                      <p className="text-xs text-muted-foreground/60">Forecast details will appear once a proposal is saved</p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-4">
                      {isSelling && client.closing_probability != null && (
                        <div className="relative shrink-0" style={{ width: 120, height: 120 }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <RadialBarChart
                              cx="50%"
                              cy="50%"
                              innerRadius={36}
                              outerRadius={56}
                              startAngle={90}
                              endAngle={-270}
                              data={[
                                { value: client.closing_probability, fill: "#3b82f6" },
                                { value: 100 - client.closing_probability, fill: "#e2e8f0" },
                              ]}
                            >
                              <RadialBar dataKey="value" cornerRadius={4} background={false} />
                            </RadialBarChart>
                          </ResponsiveContainer>
                          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-xs font-bold leading-none">{client.closing_probability}%</span>
                            <span className="text-[9px] text-muted-foreground leading-none mt-0.5">Close</span>
                          </div>
                        </div>
                      )}
                      <div className="flex-1 space-y-2.5 min-w-0">
                        {projectedValue != null && (
                          <div>
                            <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                              Projected Value{latestProposal?.status === "accepted" ? " · accepted proposal" : latestProposal ? " · from proposal" : ""}
                            </div>
                            <div className="text-lg font-bold text-green-600 leading-tight">{formatCurrency(projectedValue)}</div>
                          </div>
                        )}
                        {isSelling && client.expected_close_date && (
                          <div>
                            <div className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Est. Close Date</div>
                            <div className="text-sm font-semibold text-slate-700">{formatDate(client.expected_close_date)}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                );
              })()
            )}

            {/* ── Proposals (multiple) ── */}
            <div className="border-t mt-4 pt-3">
              <div className="space-y-1.5 max-h-[180px] overflow-y-auto thin-scroll pr-1">
              {clientProposals.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-4 text-muted-foreground">
                  <FileText className="h-6 w-6 mb-1.5 text-muted-foreground/30" />
                  <p className="text-xs font-medium text-muted-foreground">No proposal yet</p>
                  <p className="text-xs text-muted-foreground/60 mt-0.5">Create one to auto-populate revenue figures.</p>
                </div>
              ) : (
                clientProposals
                  .slice()
                  .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                  .map((proposal) => (
                    <Link key={proposal.id} to={`/proposals/${proposal.id}`} className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-accent/40 hover:bg-accent/70 transition-colors group">
                      {proposal.status === "accepted"
                        ? <FileCheck2 className="h-4 w-4 shrink-0 text-green-500" />
                        : proposal.status === "declined"
                        ? <FileX2 className="h-4 w-4 shrink-0 text-red-400" />
                        : proposal.status === "voided"
                        ? <FileX2 className="h-4 w-4 shrink-0 text-gray-400" />
                        : <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                      }
                      <div className="flex-1 min-w-0">
                        <span className={`text-sm font-medium truncate block ${proposal.status === "voided" ? "text-muted-foreground" : ""}`}>
                          {proposal.title ?? `Estimate #${proposal.estimate_number}`}
                        </span>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold capitalize border ${
                            proposal.status === "accepted" ? "bg-green-50 text-green-700 border-green-200"
                            : proposal.status === "declined" ? "bg-red-50 text-red-700 border-red-200"
                            : proposal.status === "opened"  ? "bg-purple-50 text-purple-700 border-purple-200"
                            : proposal.status === "sent"    ? "bg-blue-50 text-blue-700 border-blue-200"
                            : proposal.status === "voided"  ? "bg-gray-100 text-gray-400 border-gray-200"
                            : "bg-gray-50 text-gray-500 border-gray-200"
                          }`}>{proposal.status}</span>
                          {proposal.is_default && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold border bg-amber-50 text-amber-700 border-amber-200 flex items-center gap-0.5">
                              <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                              Default
                            </span>
                          )}
                          <span className="text-xs text-muted-foreground">{formatDate(proposal.created_at)}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 flex items-center gap-2">
                        <div className="text-sm font-semibold">{formatCurrency(proposal.total)}</div>
                        {role === "admin" && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost" size="sm"
                                className={`h-7 px-1.5 transition-opacity ${proposal.is_default ? "text-amber-500" : "text-muted-foreground opacity-0 group-hover:opacity-100"}`}
                                onClick={async (e) => {
                                  e.preventDefault();
                                  if (proposal.is_default) {
                                    await estimatesAPI.unsetDefault(proposal.id);
                                    setClientProposals((prev) => prev.map((p) => p.id === proposal.id ? { ...p, is_default: false } : p));
                                  } else {
                                    await estimatesAPI.setDefault(proposal.id, proposal.client_id);
                                    setClientProposals((prev) => prev.map((p) => ({ ...p, is_default: p.id === proposal.id })));
                                  }
                                }}
                              >
                                <Star className={`h-3.5 w-3.5 ${proposal.is_default ? "fill-amber-500" : ""}`} />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>{proposal.is_default ? "Remove default" : "Mark as default"}</TooltipContent>
                          </Tooltip>
                        )}
                        {can("can_delete_proposals") && (
                          proposal.status === "accepted" ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Button variant="ghost" size="sm" className="h-7 px-1.5 text-muted-foreground cursor-not-allowed" disabled onClick={(e) => e.preventDefault()}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>Accepted proposals cannot be deleted. Revert to draft first.</TooltipContent>
                            </Tooltip>
                          ) : (
                            <Button variant="ghost" size="sm" className="h-7 px-1.5 text-destructive hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => { e.preventDefault(); setProposalToDelete(proposal); }}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )
                        )}
                      </div>
                    </Link>
                  ))
              )}
              </div>
            </div>

            {/* ── Change Order History ── */}
            {(() => {
              const visibleCOs = clientCOs
                .sort((a: any, b: any) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
              const hasAccepted = clientProposals.some((p) => p.status === "accepted");
              if (visibleCOs.length === 0) {
                if (!hasAccepted) return null;
                return (
                  <div className="border-t mt-4 pt-3">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium mb-2 flex items-center gap-1">
                      <History className="h-3 w-3" /> Change Orders
                    </p>
                    <div className="flex flex-col items-center justify-center py-4 gap-1.5 text-center">
                      <ClipboardEdit className="h-6 w-6 text-muted-foreground/30" />
                      <p className="text-xs font-medium text-muted-foreground">No change orders yet</p>
                      <p className="text-xs text-muted-foreground/60">Change orders will appear here once added</p>
                    </div>
                  </div>
                );
              }

              const mergedCOs = visibleCOs.filter((co: any) => co.status === "merged")
                .sort((a: any, b: any) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime());
              const totalCOImpact = mergedCOs.reduce((s: number, co: any) => {
                if (co.pre_merge_total != null && co.post_merge_total != null) {
                  return s + (Number(co.post_merge_total) - Number(co.pre_merge_total));
                }
                return s + Number(co.cost_impact || 0);
              }, 0);
              const acceptedForHistory = clientProposals.find((p: any) => p.status === "accepted");
              const currentProposalTotal = Number(acceptedForHistory?.total ?? 0);
              const originalContract = mergedCOs[0]?.pre_merge_total != null
                ? Number(mergedCOs[0].pre_merge_total)
                : (currentProposalTotal > 0 ? currentProposalTotal - totalCOImpact : null);
              const currentContract = mergedCOs[mergedCOs.length - 1]?.post_merge_total != null
                ? Number(mergedCOs[mergedCOs.length - 1].post_merge_total)
                : (currentProposalTotal > 0 ? currentProposalTotal : null);

              const coStatusBadge = (status: string) => {
                if (status === "draft")          return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600">Draft</span>;
                if (status === "merged")         return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700">Merged</span>;
                if (status === "approved")       return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">Approved</span>;
                if (status === "rejected")       return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-600">Rejected</span>;
                if (status === "opened")         return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">Opened</span>;
                if (status === "pending_client") return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">Pending</span>;
                return null;
              };

              return (
                <div className="border-t mt-4 pt-3">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium mb-2 flex items-center gap-1">
                    <History className="h-3 w-3" /> Change Orders
                  </p>
                  <div className="space-y-1 max-h-[160px] overflow-y-auto thin-scroll pr-1">
                    {visibleCOs.map((co: any) => {
                      const impact = co.pre_merge_total != null && co.post_merge_total != null
                        ? Number(co.post_merge_total) - Number(co.pre_merge_total)
                        : Number(co.cost_impact || 0);
                      return (
                        <button
                          key={co.id}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-accent/60 transition-colors text-left"
                          onClick={() => navigate(`/clients/${id}/change-order/${co.id}`)}
                        >
                          <ClipboardEdit className="h-3.5 w-3.5 shrink-0 text-purple-500" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-medium truncate">{co.title}</span>
                              {coStatusBadge(co.status)}
                            </div>
                            <span className="text-[10px] text-muted-foreground">{new Date(co.updated_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                          </div>
                          {(() => {
                            const impactStr = `${impact >= 0 ? "+" : ""}${formatCurrency(impact)}`;
                            if (co.status === "merged") {
                              return <span className={`text-xs font-semibold tabular-nums shrink-0 ${impact >= 0 ? "text-green-600" : "text-red-600"}`}>{impactStr}</span>;
                            }
                            if (co.status === "approved") {
                              return <span className={`text-xs font-semibold tabular-nums shrink-0 ${impact >= 0 ? "text-blue-600" : "text-red-500"}`}>{impactStr}</span>;
                            }
                            if (co.status === "rejected") {
                              return <span className="text-xs font-semibold tabular-nums shrink-0 text-red-400 line-through opacity-60">{impactStr}</span>;
                            }
                            if (co.status === "pending_client" || co.status === "opened") {
                              return <span className="text-xs font-semibold tabular-nums shrink-0 text-amber-500">{impactStr}</span>;
                            }
                            // draft
                            return <span className="text-xs font-semibold tabular-nums shrink-0 text-muted-foreground opacity-60">{impactStr}</span>;
                          })()}
                        </button>
                      );
                    })}
                  </div>
                  {mergedCOs.length > 0 && originalContract != null && currentContract != null && (
                    <div className="mt-2 pt-2 border-t grid grid-cols-3 gap-1 text-center">
                      <div>
                        <p className="text-[9px] uppercase tracking-wide text-muted-foreground">Original</p>
                        <p className="text-xs font-semibold">{formatCurrency(originalContract)}</p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase tracking-wide text-muted-foreground">CO Impact</p>
                        <p className={`text-xs font-semibold ${totalCOImpact >= 0 ? "text-green-600" : "text-red-600"}`}>{totalCOImpact >= 0 ? "+" : ""}{formatCurrency(totalCOImpact)}</p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase tracking-wide text-muted-foreground">Current</p>
                        <p className="text-xs font-bold text-green-600">{formatCurrency(currentContract)}</p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {!["active", "completed"].includes(client.status) && (
              <p className="text-[10px] text-muted-foreground/50 text-center mt-4 pt-3 border-t">
                Project Financials will appear when project becomes active.
              </p>
            )}
          </CardContent>
        </Card>

      </div>

      {/* ── Project Info ── */}
      {clientProjects.length > 0 && clientProjects.map((project) => (
        <Card key={project.id}>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <Badge className={getProjectStatusColor(project.status)}>{project.status?.replace("_", " ")}</Badge>
              {!(role === "sales_rep" && ["sold", "active", "completed"].includes(project.status)) && (
              <button onClick={() => { setEditingProject(project); setEditProjectOpen(true); }} className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
                <Pencil className="h-3.5 w-3.5" />
              </button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Contract Value</p>
                <p className="font-semibold text-base">{formatCurrency(project.totalValue ?? 0)}</p>
              </div>
              {role !== "sales_rep" && (
              <div>
                <p className="text-xs text-muted-foreground">Gross Profit</p>
                {(() => {
                  const d = gpHealthData[project.id];
                  const cv = gpRevenueOf(d, project);
                  // Header shows Projected GP — tracks real numbers continuously, including
                  // reflecting an overage immediately (Jonathan, Sep 29 2026). See
                  // computeProjectedGP for the full history of this field.
                  const headerGP = computeProjectedGP(d, project);
                  return role === "project_manager"
                    ? <p className="font-semibold text-base text-green-600">{(cv > 0 ? (headerGP / cv) * 100 : (project.profitMargin ?? 0)).toFixed(1)}% GP</p>
                    : <p className="font-semibold text-base text-green-600">{formatCurrency(headerGP)}</p>;
                })()}
              </div>
              )}
              {role !== "sales_rep" && (
              <div>
                <button
                  className="text-left group"
                  onClick={() => toggleGPHealth(project.id)}
                >
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    GP %
                    <ChevronDown className={`h-3 w-3 transition-transform ${gpHealthOpen[project.id] ? "rotate-180" : ""}`} />
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="h-3 w-3 text-muted-foreground/60 hover:text-muted-foreground" onClick={(e) => e.stopPropagation()} />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[220px] text-xs">
                          {project.status === "completed"
                            ? "Final GP margin — contract minus all actual costs, now that the job is closed out."
                            : "Budgeted GP margin — fixed at sale from the material and labor budgets."} Click to see the full Financial Health breakdown.
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </p>
                  <p className="font-semibold text-base group-hover:text-primary transition-colors">
                    {(() => {
                      const d = gpHealthData[project.id];
                      const cv = gpRevenueOf(d, project);
                      if (d && cv > 0) {
                        const headerGP = computeProjectedGP(d, project);
                        return (headerGP / cv * 100).toFixed(1);
                      }
                      return (project.profitMargin ?? 0).toFixed(1);
                    })()}%
                  </p>
                </button>
              </div>
              )}
              {(() => {
                const pmId = project.project_manager_id ?? null;
                const repId = project.sales_rep_id ?? null;
                const d = gpHealthData[project.id];
                const cv = gpRevenueOf(d, project);
                const headerGP = computeProjectedGP(d, project);
                // PM commission = rate x the same live projected GP the "Project Financials" card uses
                // (Jonathan, Oct 21 2026: Teresa Hammond showed $701.66 up there and $944.02 here — this
                // used to read the commission_payments row, a one-time snapshot written when the job was
                // sold/edited, which never follows later GP changes).
                const { pmRate: pmCardRate } = resolveEffectiveCommissionRates({
                  project: { pmCommissionRate: project.pmCommissionRate, salesRepCommissionRate: project.salesRepCommissionRate },
                  clientSalesRepId: client.sales_rep_id ?? null,
                  clientSalesRepCommissionRate: null,
                });
                const pmComm = pmId ? calcJobCommissionOwed({ role: "pm", ratePct: pmCardRate, liveGP: headerGP, override: project.commission_override_total ?? null }) : 0;
                const repComm = repId
                  ? projectCommPayments.filter((c: any) => c.profile_id === repId).reduce((s: number, c: any) => s + (Number(c.amount) || 0), 0)
                  : 0;
                return (<>
                  <div>
                    <p className="text-xs text-muted-foreground">Start Date</p>
                    <p className="font-medium">{project.startDate ? formatDate(project.startDate) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">End Date</p>
                    <p className="font-medium">{project.endDate ? formatDate(project.endDate) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Project Manager</p>
                    <p className="font-medium">{project.projectManagerName || "—"}</p>
                    {role !== "project_manager" && role !== "sales_rep" && (
                      <p className="text-xs font-semibold text-blue-600 mt-0.5">{formatCurrency(pmComm)}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Foreman</p>
                    <p className="font-medium">{project.foremanName || "—"}</p>
                  </div>
                  {project.salesRepName && (
                    <div>
                      <p className="text-xs text-muted-foreground">Sales Rep</p>
                      <p className="font-medium">{project.salesRepName}</p>
                      {role !== "project_manager" && (
                        <p className="text-xs font-semibold text-purple-600 mt-0.5">{formatCurrency(repComm)}</p>
                      )}
                    </div>
                  )}
                  {(pmComm > 0 || repComm > 0) && headerGP > 0 && role !== "project_manager" && role !== "sales_rep" && (
                    <div>
                      <p className="text-xs text-muted-foreground">Net Profit</p>
                      <p className="font-semibold text-base text-orange-600">{formatCurrency(Math.max(0, headerGP - pmComm - repComm))}</p>
                    </div>
                  )}
                </>);
              })()}
            </div>
            {/* ── GP Health Panel ── */}
            {gpHealthOpen[project.id] && (() => {
              const d = gpHealthData[project.id];
              if (!d) return (
                <div className="border-t pt-3 flex items-center justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              );

              const projFinPanel = computeProjectedFinancials(d, project);
              // Revenue = contract value minus sales tax; budgets include the planned PM Labor Hours cost
              const contractValue = projFinPanel.revenue;
              const totalBudget = d.materialBudget + d.laborBudget + (project.status === "completed" ? 0 : (d.pmLaborPlannedCost ?? 0));
              // Jonathan (Sep 24 2026 follow-up ticket) — exact formulas:
              // Budgeted GP = Contract Value − Materials Budget − Labor Budget. Fixed at sale.
              const budgetedGP = contractValue - totalBudget;
              const budgetedGPPct = contractValue > 0 ? (budgetedGP / contractValue) * 100 : 0;
              // Projected GP: for each category, Projected Cost = the greater of Actual and
              // (Committed if a commitment exists, otherwise Budget). Materials has no
              // commitment source in this system (purchase_orders carries no dollar amount),
              // so it always falls back to max(Actual, Budget). Labor's commitment is the FIO
              // assignment — d.laborProjected already computes max(fioAssigned, laborPaid) plus
              // any labor receipts, from loadGpHealth.
              // Category completion (Jonathan follow-up, Sep 24 2026): once a category is
              // marked complete, its Projected Cost collapses to the literal Actual, releasing
              // any unspent budget/commitment into Projected GP. At job closeout ("completed"
              // status) both categories are treated as complete automatically, regardless of
              // the individual toggles — final Projected GP = Contract − all Actuals.
              const jobComplete = project.status === "completed";
              const materialsComplete = jobComplete || !!project.materials_complete;
              const laborComplete = jobComplete || !!project.labor_complete;
              const materialProjected = materialsComplete ? d.materialActual : Math.max(d.materialActual, d.materialBudget);
              const laborProjected = laborComplete ? d.laborActual : (d.laborProjected ?? Math.max(d.laborActual, d.laborBudget));
              const projectedGP = contractValue - materialProjected - laborProjected - projFinPanel.pmLaborProjected;
              const projectedGPPct = contractValue > 0 ? (projectedGP / contractValue) * 100 : 0;

              // ── Commissions card (Jonathan, Nov 12 2026: "the system is adding what's been paid out + what it believes
              // is remaining ... the total should show what's remaining"). The pending commission_payments row is the
              // WHOLE commission written when the job was sold, and payouts are separate "manual_payout" rows that are
              // part of it, so paid + pending counted the paid part twice (Easler: $592.61 + $1,577.74 = $2,170.35).
              // Same math as the Project Manager line on this page and as Payroll: commission = the live number
              // (PM: rate x live projected GP; rep: rate x subtotal, closed jobs keep the old GP basis; an override wins),
              // remaining = commission - manual payouts.
              const commRates = resolveEffectiveCommissionRates({
                project: { pmCommissionRate: project.pmCommissionRate, salesRepCommissionRate: project.salesRepCommissionRate },
                clientSalesRepId: client.sales_rep_id ?? null,
                clientSalesRepCommissionRate: null,
              });
              const cardPmId = project.project_manager_id ?? null;
              const cardRepId = project.sales_rep_id ?? null;
              const override = project.commission_override_total != null ? Number(project.commission_override_total) : null;
              const acceptedForCard = clientProposals.find((p: any) => p.status === "accepted");
              const repRowsFallback = cardRepId
                ? projectCommPayments.filter((c: any) => c.profile_id === cardRepId && c.payout_type !== "manual_payout").reduce((sum: number, c: any) => sum + (Number(c.amount) || 0), 0)
                : 0;
              const repOwedFormula = calcJobCommissionOwed({
                role: "rep", ratePct: commRates.salesRepRate, status: project.status, completedAt: project.completed_at, storedGP: project.grossProfit,
                subtotal: Number(acceptedForCard?.subtotal ?? project.totalValue) || 0, override,
              });
              const pmOwed = cardPmId ? calcJobCommissionOwed({ role: "pm", ratePct: commRates.pmRate, liveGP: projFinPanel.gp, override }) : 0;
              const pmPaidOut = commissionPaidOut(projectCommPayments, cardPmId);
              // no rate configured on the rep: fall back to what is on record rather than showing $0
              const repOwed = cardRepId ? (repOwedFormula > 0 ? repOwedFormula : repRowsFallback) : 0;
              const repPaidOut = commissionPaidOut(projectCommPayments, cardRepId);
              const pmRemaining = commissionRemaining(pmOwed, pmPaidOut);
              const repRemaining = commissionRemaining(repOwed, repPaidOut);
              const otherRemaining = d.otherCommDue ?? 0; // someone no longer assigned: their rows as recorded
              const totalRemaining = pmRemaining + repRemaining + otherRemaining;
              const showCommissionsCard = pmOwed > 0 || repOwed > 0 || (d.otherCommPaid ?? 0) > 0 || otherRemaining > 0 || pmPaidOut > 0 || repPaidOut > 0;
              const commissionBlock = (title: string, basis: string, owed: number, paid: number, remaining: number) => (
                <div className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">{title}</span>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{basis}</span>
                    <span className="font-semibold text-purple-700">{formatCurrency(owed)}</span>
                  </div>
                  {paid > 0 && (
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Paid out</span>
                      <span className="font-semibold text-purple-700">{formatCurrency(paid)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Remaining</span>
                    <span className="font-semibold text-amber-600">{formatCurrency(remaining)}</span>
                  </div>
                </div>
              );
              const toggleCategoryComplete = async (field: "materials_complete" | "labor_complete", value: boolean) => {
                try {
                  await projectsAPI.update(project.id, { [field]: value });
                  setClientProjects((prev) => prev.map((p: any) => p.id === project.id ? { ...p, [field]: value } : p));
                } catch {
                  toast.error("Failed to update category status — please try again.");
                }
              };

              const health = (projected: number, budget: number) => {
                if (budget === 0) return "text-muted-foreground";
                const ratio = projected / budget;
                if (ratio <= 0.9) return "text-green-600";
                if (ratio <= 1.0) return "text-amber-500";
                return "text-red-600";
              };
              const healthBg = (projected: number, budget: number) => {
                if (budget === 0) return "bg-gray-50";
                const ratio = projected / budget;
                if (ratio <= 0.9) return "bg-green-50 border-green-200";
                if (ratio <= 1.0) return "bg-amber-50 border-amber-200";
                return "bg-red-50 border-red-200";
              };
              // Variance compares Projected Cost to Budget, not Actual to Budget — and before
              // any cost is recorded (actual = $0, nothing committed), shows a neutral
              // "Not started" state instead of a misleading "under budget".
              const overUnder = (projected: number, budget: number, actual: number, committed?: number) => {
                if (budget === 0) return null;
                if (actual === 0 && !(committed && committed > 0)) {
                  return <span className="text-muted-foreground text-xs font-medium">Not started — $0 of {formatCurrency(budget)} spent</span>;
                }
                const diff = budget - projected;
                return diff >= 0
                  ? <span className="text-green-600 text-xs font-medium">{formatCurrency(diff)} under budget</span>
                  : <span className="text-red-600 text-xs font-medium">{formatCurrency(Math.abs(diff))} OVER budget</span>;
              };

              return (
                <div className="border-t pt-4 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Financial Health</p>

                  {/* Budgeted GP vs Projected GP */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="border rounded-lg p-3 bg-gray-50">
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        Budgeted GP
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-muted-foreground/60 hover:text-muted-foreground cursor-pointer" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[240px] text-xs">
                              What GP should be based on the material and labor budgets. Fixed at sale, doesn't change as actual costs come in.
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </p>
                      <p className="font-bold text-base text-green-600">{formatCurrency(budgetedGP)}</p>
                      <p className="text-xs text-muted-foreground">{budgetedGPPct.toFixed(1)}% margin</p>
                    </div>
                    <div className={`border rounded-lg p-3 ${projectedGP >= budgetedGP ? "bg-green-50 border-green-200" : projectedGP >= 0 ? "bg-amber-50 border-amber-200" : "bg-red-50 border-red-200"}`}>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        Projected GP
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-muted-foreground/60 hover:text-muted-foreground cursor-pointer" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[240px] text-xs">
                              Expected profit at completion based on actual spend, locked-in commitments, and remaining budget.
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </p>
                      <p className={`font-bold text-base ${projectedGP >= budgetedGP ? "text-green-600" : projectedGP >= 0 ? "text-amber-600" : "text-red-600"}`}>
                        {formatCurrency(projectedGP)}
                      </p>
                      <p className="text-xs text-muted-foreground">{projectedGPPct.toFixed(1)}% margin</p>
                    </div>
                  </div>

                  {/* Material breakdown */}
                  {/* Materials has no "committed" figure (POs carry no dollar amount), so its remaining
                      budget and colour track Actual spend in real time. Projected Cost (max(actual,
                      budget)) only feeds Projected GP — using it here pinned this to "$0.00 under". */}
                  <div className={`border rounded-lg p-3 space-y-1.5 ${healthBg(d.materialActual, d.materialBudget)}`}>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold">Materials</p>
                      {overUnder(d.materialActual, d.materialBudget, d.materialActual)}
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Budget: <span className="font-medium text-foreground">{formatCurrency(d.materialBudget)}</span></span>
                      <span>Actual: <span className={`font-semibold ${health(d.materialActual, d.materialBudget)}`}>{formatCurrency(d.materialActual)}</span></span>
                    </div>
                    {d.materialBudget > 0 && (
                      <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${d.materialActual / d.materialBudget > 1 ? "bg-red-500" : d.materialActual / d.materialBudget > 0.9 ? "bg-amber-400" : "bg-green-500"}`}
                          style={{ width: `${Math.min((d.materialActual / d.materialBudget) * 100, 100)}%` }}
                        />
                      </div>
                    )}
                    {!jobComplete && (
                      <label className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!project.materials_complete}
                          onChange={(e) => toggleCategoryComplete("materials_complete", e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-gray-300"
                        />
                        Mark materials complete
                      </label>
                    )}
                  </div>

                  {/* Labor breakdown */}
                  <div className={`border rounded-lg p-3 space-y-1.5 ${healthBg(laborProjected, d.laborBudget)}`}>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold">Labor</p>
                      {overUnder(laborProjected, d.laborBudget, d.laborActual, d.fioAssigned)}
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Budget: <span className="font-medium text-foreground">{formatCurrency(d.laborBudget)}</span></span>
                      <span>Actual: <span className={`font-semibold ${health(laborProjected, d.laborBudget)}`}>{formatCurrency(d.laborActual)}</span></span>
                    </div>
                    {(d.fioAssigned ?? 0) > 0 && (
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>Committed (FIO):</span>
                          <span className="font-medium text-foreground">{formatCurrency(d.fioAssigned)}</span>
                        </div>
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>Paid to Crew:</span>
                          <span className="font-medium text-foreground">{formatCurrency(d.crewPaid ?? 0)}</span>
                        </div>
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>Remaining Crew Balance:</span>
                          <span className="font-semibold text-amber-600">{formatCurrency(Math.max(0, (d.fioAssigned ?? 0) - (d.crewPaid ?? 0)))}</span>
                        </div>
                      </div>
                    )}
                    {d.laborBudget > 0 && (
                      <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${d.laborActual / d.laborBudget > 1 ? "bg-red-500" : d.laborActual / d.laborBudget > 0.9 ? "bg-amber-400" : "bg-green-500"}`}
                          style={{ width: `${Math.min((d.laborActual / d.laborBudget) * 100, 100)}%` }}
                        />
                      </div>
                    )}
                    {!jobComplete && (
                      <label className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!project.labor_complete}
                          onChange={(e) => toggleCategoryComplete("labor_complete", e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-gray-300"
                        />
                        Mark labor complete
                      </label>
                    )}
                  </div>

                  {/* Mileage — actual cost from approved/paid attributed trips (no budget line) */}
                  {(d.mileageActual ?? 0) > 0 && (
                    <div className="border rounded-lg p-3 space-y-1.5 bg-blue-50 border-blue-200">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold">Mileage</p>
                        <span className="text-[11px] text-muted-foreground">from approved trips</span>
                      </div>
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Reimbursed to employees</span>
                        <span className="font-semibold text-blue-700">{formatCurrency(d.mileageActual)}</span>
                      </div>
                    </div>
                  )}

                  {/* Commissions — PM and Sales Rep shown separately so removing one is visibly reflected */}
                  {showCommissionsCard && (
                    <div className="border rounded-lg p-3 space-y-2 bg-purple-50 border-purple-200">
                      <p className="text-xs font-semibold">Commissions</p>
                      {(pmOwed > 0 || pmPaidOut > 0) && commissionBlock(
                        `PM — ${clientProjects[0]?.projectManagerName || "—"}`,
                        override != null ? "Commission (set manually)" : `Commission (${commRates.pmRate}% of live GP)`,
                        pmOwed, pmPaidOut, pmRemaining,
                      )}
                      {(repOwed > 0 || repPaidOut > 0) && commissionBlock(
                        `Sales Rep — ${clientProjects[0]?.salesRepName || "—"}`,
                        override != null ? "Commission (set manually)" : project.status === "completed" ? `Commission (${commRates.salesRepRate}% of GP)` : `Commission (${commRates.salesRepRate}% of subtotal)`,
                        repOwed, repPaidOut, repRemaining,
                      )}
                      {((d.otherCommPaid ?? 0) > 0 || (d.otherCommDue ?? 0) > 0) && (
                        <div className="space-y-1">
                          <span className="text-[11px] text-muted-foreground">Other / Previous</span>
                          {(d.otherCommPaid ?? 0) > 0 && (
                            <div className="flex justify-between text-xs text-muted-foreground">
                              <span>Paid out</span>
                              <span className="font-semibold text-purple-700">{formatCurrency(d.otherCommPaid)}</span>
                            </div>
                          )}
                          {(d.otherCommDue ?? 0) > 0 && (
                            <div className="flex justify-between text-xs text-muted-foreground">
                              <span>Remaining</span>
                              <span className="font-semibold text-amber-600">{formatCurrency(d.otherCommDue)}</span>
                            </div>
                          )}
                        </div>
                      )}
                      <div className="flex justify-between text-xs font-medium border-t pt-1.5 mt-0.5">
                        <span>Total remaining</span>
                        <span className="text-purple-800">{formatCurrency(totalRemaining)}</span>
                      </div>
                    </div>
                  )}

                  {d.materialActual === 0 && d.laborActual === 0 && (d.mileageActual ?? 0) === 0 && (
                    <p className="text-xs text-muted-foreground text-center pb-1">No cost attributions yet — Projected GP updates automatically as you add receipts.</p>
                  )}
                  {d.isFallbackBudget && (
                    <p className="text-xs text-muted-foreground text-center pb-1">* Material/labor split estimated at 70/30 — product cost breakdown not available in proposal line items.</p>
                  )}
                </div>
              );
            })()}

            {client.status === "active" && (() => {
              const paid = clientPayments.filter((p) => p.is_paid).reduce((s, p) => s + (p.amount ?? 0), 0);
              const total = clientPayments.reduce((s, p) => s + (p.amount ?? 0), 0);
              const pct = total > 0 ? Math.round((paid / total) * 100) : 0;
              return (
                <div className="pt-2 border-t space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium">Payment Progress</span>
                    <span className="font-semibold">{pct}% · {formatCurrency(paid)} of {formatCurrency(total)}</span>
                  </div>
                  <Progress value={pct} className="h-2" />
                </div>
              );
            })()}
          </CardContent>
        </Card>
      ))}

      {/* ── Project Actions — only visible for Sold / Active / Completed ── */}
      {clientProjects.length > 0 && ["sold", "active", "completed"].includes(client.status) && (() => {
        const tileClass = "flex items-center gap-3 border rounded-lg p-4 hover:bg-accent/40 transition-colors text-left";
        return (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <button onClick={() => setPurchaseOrdersOpen(true)} className={tileClass} disabled={isReadOnlyCompleted}>
              <div className="h-9 w-9 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0"><Package className="h-5 w-5 text-amber-600" /></div>
              <div><p className="font-semibold text-sm">Purchase Orders</p><p className="text-xs text-muted-foreground">{isReadOnlyCompleted ? "View only" : "Order materials"}</p></div>
            </button>
            <button onClick={() => navigate(`/clients/${id}/change-order`)} className={tileClass} disabled={isReadOnlyCompleted}>
              <div className="h-9 w-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0"><ClipboardEdit className="h-5 w-5 text-blue-600" /></div>
              <div><p className="font-semibold text-sm">Change Orders</p><p className="text-xs text-muted-foreground">{isReadOnlyCompleted ? "View only" : "Scope changes"}</p></div>
            </button>
            {role !== "sales_rep" && (
            <button onClick={() => setFioOpen(true)} className={tileClass}>
              <div className="h-9 w-9 rounded-lg bg-green-50 border border-green-200 flex items-center justify-center shrink-0"><FileText className="h-5 w-5 text-green-600" /></div>
              <div><p className="font-semibold text-sm">FIO</p><p className="text-xs text-muted-foreground">Crew labor schedule</p></div>
            </button>
            )}
            {role !== "sales_rep" && (
            <button onClick={() => setCostAttributionsOpen(true)} className={tileClass}>
              <div className="h-9 w-9 rounded-lg bg-purple-50 border border-purple-200 flex items-center justify-center shrink-0"><TrendingUp className="h-5 w-5 text-purple-600" /></div>
              <div><p className="font-semibold text-sm">Cost Attributions</p><p className="text-xs text-muted-foreground">Receipts &amp; actuals</p></div>
            </button>
            )}
            <button onClick={() => setPaymentTrackingOpen(true)} className={tileClass}>
              <div className="h-9 w-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0"><DollarSign className="h-5 w-5 text-emerald-600" /></div>
              <div><p className="font-semibold text-sm">Payments</p><p className="text-xs text-muted-foreground">Monitor collections</p></div>
            </button>
            {role !== "sales_rep" && (can("can_view_admin_portal") || can("can_edit_clients")) && (
              <button onClick={handleOpenPortalDialog} className={tileClass}>
                <div className="h-9 w-9 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center shrink-0"><Globe className="h-5 w-5 text-sky-600" /></div>
                <div><p className="font-semibold text-sm">Client Portal</p><p className="text-xs text-muted-foreground">Generate client link</p></div>
              </button>
            )}
          </div>
        );
      })()}

      {/* ── Client Portal usage (visit frequency) ── */}
      {id && <ClientPortalActivity clientId={id} />}

      {/* ── Job site photos — thumbnail gallery (Jonathan, Nov 11 2026) ── */}
      <SitePhotosCard
        files={photos}
        onPreview={(f) => setPreviewFile(f)}
        onStageChange={async (fileId, stage) => {
          const prev = photos;
          setPhotos((ps) => ps.map((p) => (p.id === fileId ? { ...p, photo_stage: stage } : p)));
          try {
            await filesAPI.update(fileId, { photo_stage: stage });
          } catch (e: any) {
            setPhotos(prev);
            toast.error(/photo_stage/.test(e.message ?? "") ? "Before/After tags need migration 141 first." : (e.message || "Could not save the tag."));
          }
        }}
      />

      {/* ── Notes & Files + Activity Log ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Notes & Files */}
        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <StickyNote className="h-4 w-4" />
              Notes & Files
              {(noteEntries.length + photos.length) > 0 && (
                <span className="ml-auto text-xs font-normal text-muted-foreground">{noteEntries.length + photos.length} items</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Compact upload row */}
            {!isReadOnlyCompleted && (
            <div className="flex gap-2 items-center">
              <div
                className={`flex-1 border border-dashed rounded-lg px-4 py-2 flex items-center gap-3 cursor-pointer transition-colors ${isDraggingFile ? "border-primary bg-primary/5" : "hover:border-primary"} ${uploadingPhoto ? "opacity-60 pointer-events-none" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setIsDraggingFile(true); }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={handleFileDrop}
                onClick={() => document.getElementById("photo-upload")?.click()}
              >
                <input id="photo-upload" type="file" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" multiple className="hidden" onChange={handlePhotoUpload} />
                {uploadingPhoto
                  ? <><Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" /><span className="text-xs text-muted-foreground">Uploading...</span></>
                  : <><Upload className="h-4 w-4 text-muted-foreground shrink-0" /><span className="text-xs text-muted-foreground">{isDraggingFile ? "Drop files here" : "Click or drag to upload"}</span></>
                }
              </div>
            </div>
            )}

            {/* Inline note input */}
            {!isReadOnlyCompleted && (
            <div className="space-y-1">
              <div className="flex gap-2">
                <Input
                  placeholder="Add a note for your team..."
                  value={notes}
                  onChange={(e) => { setNotes(e.target.value); if (e.target.value.trim()) setNotesErr(""); }}
                  onKeyDown={(e) => { if (e.key === "Enter") handleSaveNotes(); }}
                  className={`text-sm${notesErr ? " border-red-500" : ""}`}
                />
                <Button size="sm" onClick={handleSaveNotes} disabled={savingNotes} className="shrink-0">
                  {savingNotes ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add"}
                </Button>
              </div>
              {notesErr && <p className="text-xs text-red-500">{notesErr}</p>}
            </div>
            )}

            {/* Notes + Files feed — 8 per page, edit + delete on every item */}
            <NotesFilesFeed
              notes={noteEntries}
              files={photos}
              fileTypes={fileTypes}
              canDeleteNotes={can("can_delete_notes")}
              canDeleteFiles={can("can_delete_files")}
              canEdit={!isReadOnlyCompleted}
              onOpenNote={(n) => { setSelectedNote(n); setEditingNoteContent(n.content); }}
              onDeleteNote={(noteId) => setPendingDeleteNote(noteId)}
              onPreviewFile={(f) => setPreviewFile(f)}
              onEditFile={(f) => setEditingFile(f)}
              onDeleteFile={(f) => setPendingDeleteFile(f)}
            />
          </CardContent>
        </Card>

        {/* Activity Log */}
        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4" />
              Activity Log
              {activityTotal > 0 && (
                <span className="ml-auto text-xs font-normal text-muted-foreground">{activityTotal} event{activityTotal !== 1 ? "s" : ""}</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {activityLog.length > 0 ? (
              <div className="max-h-[310px] overflow-y-auto thin-scroll pr-1">
                {activityLog.map((entry) => {
                  const type = entry.action_type ?? "";
                  const icon =
                    type === "appointment_scheduled"     ? <Calendar className="h-3.5 w-3.5 text-purple-500" />
                    : type === "appointment_met"         ? <CalendarCheck className="h-3.5 w-3.5 text-green-500" />
                    : type === "email_sent"              ? <Mail className="h-3.5 w-3.5 text-blue-500" />
                    : type === "docusign_sent"           ? <FileSignature className="h-3.5 w-3.5 text-indigo-500" />
                    : type === "docusign_completed"      ? <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                    : type === "docusign_declined"       ? <XCircle className="h-3.5 w-3.5 text-red-500" />
                    : type === "cert_docusign_sent"      ? <FileSignature className="h-3.5 w-3.5 text-indigo-500" />
                    : type === "cert_docusign_completed" ? <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                    : type === "note_added"              ? <StickyNote className="h-3.5 w-3.5 text-amber-500" />
                    : type === "note_deleted"            ? <StickyNote className="h-3.5 w-3.5 text-red-400" />
                    : type === "file_uploaded"           ? <Upload className="h-3.5 w-3.5 text-cyan-500" />
                    : type === "file_deleted"            ? <Trash2 className="h-3.5 w-3.5 text-red-400" />
                    : type === "payment_reminder_sent"  ? <Bell className="h-3.5 w-3.5 text-amber-500" />
                    : type === "payment_received"        ? <DollarSign className="h-3.5 w-3.5 text-green-500" />
                    : type === "payment_milestone_added" ? <CreditCard className="h-3.5 w-3.5 text-green-400" />
                    : type === "status_changed"          ? <MoveRight className="h-3.5 w-3.5 text-orange-500" />
                    : type === "pipeline_changed"        ? <ArrowRightLeft className="h-3.5 w-3.5 text-orange-400" />
                    : type === "scope_added"             ? <Plus className="h-3.5 w-3.5 text-teal-500" />
                    : type === "scope_removed"           ? <Minus className="h-3.5 w-3.5 text-red-400" />
                    : type === "lead_source_changed"     ? <MapPin className="h-3.5 w-3.5 text-pink-500" />
                    : type === "client_updated"          ? <Pencil className="h-3.5 w-3.5 text-slate-500" />
                    : type === "forecast_updated"        ? <TrendingUp className="h-3.5 w-3.5 text-blue-400" />
                    : type === "po_created"              ? <ShoppingCart className="h-3.5 w-3.5 text-violet-500" />
                    : type === "po_status_updated"       ? <Package className="h-3.5 w-3.5 text-violet-400" />
                    : type === "co_created"              ? <ClipboardEdit className="h-3.5 w-3.5 text-orange-500" />
                    : type === "co_updated"              ? <ClipboardEdit className="h-3.5 w-3.5 text-yellow-500" />
                    : type === "co_deleted"              ? <ClipboardEdit className="h-3.5 w-3.5 text-red-400" />
                    : type === "co_merged"               ? <ClipboardEdit className="h-3.5 w-3.5 text-green-500" />
                    : type === "co_status_updated"       ? <ClipboardEdit className="h-3.5 w-3.5 text-blue-500" />
                    : type === "po_updated"              ? <Package className="h-3.5 w-3.5 text-violet-400" />
                    : type === "po_deleted"              ? <Package className="h-3.5 w-3.5 text-red-400" />
                    : type === "receipt_added"           ? <Receipt className="h-3.5 w-3.5 text-emerald-500" />
                    : type === "receipt_deleted"         ? <Receipt className="h-3.5 w-3.5 text-red-400" />
                    : type === "scope_acknowledged"      ? <HardHat className="h-3.5 w-3.5 text-green-600" />
                    : type === "fio_created"             ? <HardHat className="h-3.5 w-3.5 text-stone-500" />
                    : type === "project_created"         ? <FolderOpen className="h-3.5 w-3.5 text-blue-500" />
                    : type === "proposal_created"        ? <FileText className="h-3.5 w-3.5 text-blue-400" />
                    : type === "proposal_accepted"       ? <FileCheck2 className="h-3.5 w-3.5 text-green-500" />
                    : type === "proposal_rejected"       ? <FileX2 className="h-3.5 w-3.5 text-red-400" />
                    : type === "proposal_deleted"        ? <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    : type === "email_bounced"           ? <MailX className="h-3.5 w-3.5 text-red-500" />
                    : type === "contact_attempt"         ? <PhoneCall className="h-3.5 w-3.5 text-amber-500" />
                    : type === "sms_failed"              ? <PhoneMissed className="h-3.5 w-3.5 text-red-500" />
                    : type === "proposal_sent"           ? <Send className="h-3.5 w-3.5 text-blue-600" />
                    : type === "project_value_updated"   ? <TrendingUp className="h-3.5 w-3.5 text-green-600" />
                    : type === "project_updated"         ? <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
                    : type === "portal_link_generated"   ? <Globe className="h-3.5 w-3.5 text-sky-500" />
                    : type === "portal_email_sent"       ? <Mail className="h-3.5 w-3.5 text-sky-500" />
                    : type === "portal_viewed"           ? <Eye className="h-3.5 w-3.5 text-sky-400" />
                    : type === "change_order_approved"   ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                    : type === "change_order_rejected"   ? <XCircle className="h-3.5 w-3.5 text-red-400" />
                    : type === "proposal_declined"       ? <FileX2 className="h-3.5 w-3.5 text-red-400" />
                    : type === "fio_updated"             ? <HardHat className="h-3.5 w-3.5 text-yellow-500" />
                    : type === "crew_payment_submitted"  ? <DollarSign className="h-3.5 w-3.5 text-amber-500" />
                    : type.includes("pdf_exported")      ? <FileDown className="h-3.5 w-3.5 text-slate-400" />
                    : <History className="h-3.5 w-3.5 text-muted-foreground" />;
                  // Normalize both new format (uses "||") and legacy formats into [shortDesc, detailText]
                  const normalizeActivity = (desc: string): [string, string] => {
                    if (!desc) return ["", ""];
                    // New format: "short||detail lines"
                    if (desc.includes("||")) return desc.split("||") as [string, string];
                    // Legacy: DocuSign/Certificate — "X sent to Name (email) on Date — envelope ID: id"
                    const docuMatch = desc.match(/^(.+?)\s*\(([^)]+@[^)]+)\)\s+on\s+(.+?)\s+—\s+envelope ID:\s*(.+)$/);
                    if (docuMatch) return [
                      docuMatch[1].trim(),
                      `Email: ${docuMatch[2]}\nDate: ${docuMatch[3]}\nEnvelope ID: ${docuMatch[4]}`,
                    ];
                    // Legacy: portal link — "Client portal link generated: https://..."
                    const portalMatch = desc.match(/^(Client portal link generated):\s*(https?:\/\/.+)$/);
                    if (portalMatch) return [portalMatch[1], `URL: ${portalMatch[2]}`];
                    // Legacy: proposal/CO sent with trailing email — "... — email@domain.com"
                    const emailTrailMatch = desc.match(/^(.+?)\s+—\s+([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})$/);
                    if (emailTrailMatch) return [emailTrailMatch[1], `Email: ${emailTrailMatch[2]}`];
                    // Legacy: "Email sent to email@...: Subject"
                    const emailSentMatch = desc.match(/^(Email sent to)\s+([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}):\s*(.+)$/);
                    if (emailSentMatch) return [`${emailSentMatch[1]} client`, `Email: ${emailSentMatch[2]}\nSubject: ${emailSentMatch[3]}`];
                    // No detail to extract
                    return [desc, ""];
                  };
                  const [shortDesc, detailText] = normalizeActivity(entry.description ?? "");
                  return (
                    <div key={entry.id} className="flex gap-3 py-2.5 border-b last:border-0">
                      <div className="shrink-0 mt-0.5">{icon}</div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm">{shortDesc}</p>
                        {entry.tracking_id && <EmailOpenBadge row={emailTracking[entry.tracking_id]} />}
                        {detailText && (
                          <div className="mt-1">
                            <button
                              onClick={() => setActivityExpanded(prev => {
                                const next = new Set(prev);
                                next.has(entry.id) ? next.delete(entry.id) : next.add(entry.id);
                                return next;
                              })}
                              className="text-[11px] text-blue-600 hover:underline font-medium focus:outline-none"
                            >
                              {activityExpanded.has(entry.id) ? "Hide detail ▴" : "Show detail ▾"}
                            </button>
                            {activityExpanded.has(entry.id) && (
                              <div className="mt-1.5 pl-2 border-l-2 border-muted space-y-0.5">
                                {detailText.split("\n").map((line, i) => (
                                  <p key={i} className="text-xs text-muted-foreground break-all">{line}</p>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          {(() => {
                            const roleStyles: Record<string, string> = {
                              admin:           "bg-green-100 text-green-700",
                              project_manager: "bg-blue-100 text-blue-700",
                              sales_rep:       "bg-purple-100 text-purple-700",
                              foreman:         "bg-orange-100 text-orange-700",
                            };
                            const roleLabels: Record<string, string> = {
                              admin:           "Admin",
                              project_manager: "PM",
                              sales_rep:       "Sales Rep",
                              foreman:         "Foreman",
                            };
                            if (entry.performer) {
                              const name = `${entry.performer.first_name ?? ""} ${entry.performer.last_name ?? ""}`.trim();
                              const role = entry.performer.role ?? "";
                              return (
                                <>
                                  <span className="text-xs font-medium text-foreground">{name}</span>
                                  {role && (
                                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${roleStyles[role] ?? "bg-gray-100 text-gray-600"}`}>
                                      {roleLabels[role] ?? role}
                                    </span>
                                  )}
                                  <span className="text-xs text-muted-foreground">·</span>
                                </>
                              );
                            }
                            if (["proposal_accepted", "proposal_rejected", "proposal_declined", "change_order_approved", "change_order_rejected", "portal_viewed"].includes(entry.action_type)) {
                              const clientName = `${client?.first_name ?? ""} ${client?.last_name ?? ""}`.trim() || "Client";
                              return (
                                <>
                                  <span className="text-xs font-medium text-foreground">{clientName}</span>
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-teal-100 text-teal-700">Client</span>
                                  <span className="text-xs text-muted-foreground">·</span>
                                </>
                              );
                            }
                            return (
                              <>
                                <span className="text-xs font-medium text-foreground">System</span>
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">Auto</span>
                                <span className="text-xs text-muted-foreground">·</span>
                              </>
                            );
                          })()}
                          <span className="text-xs text-muted-foreground">
                            {new Date(entry.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-8 space-y-2">
                <History className="h-8 w-8 mx-auto text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">No activity yet</p>
                <p className="text-xs text-muted-foreground">Emails, appointments, status changes, and payments will appear here automatically.</p>
              </div>
            )}
            {activityHasMore && (
              <div className="pt-2 text-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={loadMoreActivity}
                  disabled={activityLoadingMore}
                  className="text-xs text-muted-foreground h-7"
                >
                  {activityLoadingMore
                    ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Loading...</>
                    : <><ChevronDown className="h-3 w-3 mr-1.5" />Load older activity</>}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

      </div>

      <div className="space-y-4">

        {/* ── Payment Tracking Modal ── */}
        <Dialog open={paymentTrackingOpen} onOpenChange={setPaymentTrackingOpen}>
          <DialogContent className="max-w-2xl flex flex-col max-h-[85vh] p-0 gap-0">
            {/* Fixed header */}
            <div className="px-6 pt-6 pb-4 border-b shrink-0 pr-12">
              <div className="flex items-center justify-between mb-1">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <DollarSign className="h-5 w-5" />
                  Payment Tracking
                </h2>
                {clientPayments.length > 0 && (
                  <TooltipProvider>
                    <div className="flex items-center gap-1">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            onClick={handleOpenPreview}
                            disabled={previewRendering}
                            className="p-1.5 rounded border border-border hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors"
                          >
                            {previewRendering ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Preview PDF</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            onClick={handleDownloadStatement}
                            disabled={downloadingStatement}
                            className="p-1.5 rounded border border-border hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors"
                          >
                            {downloadingStatement ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Download PDF</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            onClick={() => setStatementEmailOpen(true)}
                            className="p-1.5 rounded border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <Mail className="h-4 w-4" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Send via Email</TooltipContent>
                      </Tooltip>
                    </div>
                  </TooltipProvider>
                )}
              </div>
              <p className="text-sm text-muted-foreground">Monitor collections for {`${client.first_name ?? ""} ${client.last_name ?? ""}`.trim() || client.company}</p>
            </div>

            {/* Scrollable body */}
            {(() => {
              const totalAmount = clientPayments.reduce((s, p) => s + (p.amount ?? 0), 0);
              const totalPaid   = clientPayments.filter((p) => p.is_paid).reduce((s, p) => s + (p.amount ?? 0), 0);
              const pct = totalAmount > 0 ? Math.round((totalPaid / totalAmount) * 100) : 0;
              return (
                <>
                  <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                    {/* Progress bar */}
                    <div className="bg-muted/40 rounded-lg p-4 space-y-2">
                      <div className="flex items-center justify-between text-sm font-medium">
                        <span>Payment Progress</span>
                        <span>{pct}%</span>
                      </div>
                      <Progress value={pct} className="h-2" />
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Received: {formatCurrency(totalPaid)}</span>
                        <span>Remaining: {formatCurrency(totalAmount - totalPaid)}</span>
                      </div>
                    </div>

                    {/* Milestones */}
                    {clientPayments.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                        <Calendar className="h-9 w-9 mb-2 opacity-20" />
                        <p className="text-sm font-medium">No milestones added yet</p>
                        <p className="text-xs mt-1">Add payment milestones to track project progress.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {clientPayments.map((payment, idx) => {
                          const pctOfTotal = totalAmount > 0 ? Math.round((payment.amount / totalAmount) * 100) : 0;
                          const isDragTarget = paymentDragOver === idx && paymentDragIndex.current !== idx;
                          return (
                            <div
                              key={payment.id}
                              draggable={role === "admin"}
                              onDragStart={() => { paymentDragIndex.current = idx; }}
                              onDragOver={(e) => { e.preventDefault(); setPaymentDragOver(idx); }}
                              onDragLeave={() => setPaymentDragOver(null)}
                              onDrop={async () => {
                                const from = paymentDragIndex.current;
                                setPaymentDragOver(null);
                                paymentDragIndex.current = null;
                                if (from === null || from === idx) return;
                                const next = [...clientPayments];
                                const [moved] = next.splice(from, 1);
                                next.splice(idx, 0, moved);
                                setClientPayments(next);
                                await projectPaymentsAPI.reorder(next.map((p) => p.id));
                              }}
                              onDragEnd={() => { paymentDragIndex.current = null; setPaymentDragOver(null); }}
                              className={`flex items-center gap-3 border rounded-lg px-4 py-3 transition-colors
                                ${payment.is_paid ? "bg-green-50/50 border-green-200" : "hover:bg-accent/30"}
                                ${isDragTarget ? "border-primary border-2 bg-accent/40" : ""}
                                ${role === "admin" ? "cursor-grab active:cursor-grabbing" : ""}`}
                            >
                              {role === "admin" && (
                                <GripVertical className="h-4 w-4 text-muted-foreground/40 shrink-0 -ml-1" />
                              )}
                              <Checkbox
                                checked={payment.is_paid}
                                disabled={!can("can_record_payments")}
                                onCheckedChange={() => {
                                  if (!can("can_record_payments")) return;
                                  if (!payment.is_paid) {
                                    setMarkPaidOpen(payment);
                                    setPaidForm({ payment_method: "", notes: payment.notes ?? "", paid_date: new Date().toISOString().split("T")[0] });
                                  } else {
                                    projectPaymentsAPI.update(payment.id, { is_paid: false, paid_date: null, payment_method: null });
                                    setClientPayments((prev) => prev.map((p) => p.id === payment.id ? { ...p, is_paid: false, paid_date: null, payment_method: null } : p));
                                  }
                                }}
                              />
                              <div className="flex-1 min-w-0">
                                <p className={`font-semibold text-sm flex items-center gap-1.5 ${payment.is_paid ? "line-through text-muted-foreground" : ""}`}>
                                  {payment.label}
                                  {payment.is_deposit && <span className="text-[10px] font-medium bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-full no-underline" style={{ textDecoration: "none" }}>Deposit</span>}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {pctOfTotal}% · {formatCurrency(payment.amount)}
                                  {payment.stripe_fee_enabled && payment.base_amount > 0 && payment.base_amount !== payment.amount && (
                                    <span className="ml-1 text-[10px] bg-blue-50 text-blue-600 border border-blue-200 rounded px-1 py-0.5">base {formatCurrency(payment.base_amount)} + CC fee</span>
                                  )}
                                  {payment.due_date ? ` · Due ${formatDate(payment.due_date)}` : ""}
                                </p>
                                {payment.is_paid && payment.payment_method && (
                                  <p className="text-xs text-green-700 mt-0.5 flex items-center flex-wrap gap-1">
                                    <span>{payment.payment_method}{payment.paid_date ? ` · ${formatDate(payment.paid_date)}` : ""}</span>
                                    {payment.stripe_fee_amount > 0 && (
                                      <span className="text-[10px] bg-orange-50 text-orange-600 border border-orange-200 rounded px-1 py-0.5 font-medium">CC fee {formatCurrency(payment.stripe_fee_amount)}</span>
                                    )}
                                  </p>
                                )}
                              </div>
                              {role === "admin" && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button onClick={() => { setEditPayment({ ...payment, amount: String(payment.amount), due_date: payment.due_date ?? "" }); setEditPaymentOpen(true); }} className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground">
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button onClick={() => setPendingDeletePayment({ id: payment.id, label: payment.label })} className="p-1.5 rounded hover:bg-red-50 text-muted-foreground hover:text-destructive">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Fixed footer */}
                  <div className="px-6 py-4 border-t bg-background shrink-0 flex items-center justify-between">
                    <div className="space-y-1">
                      <div className="flex justify-between gap-16 text-sm font-semibold">
                        <span>Total Contract Value</span>
                        <span>{formatCurrency(clientProjects[0]?.totalValue ?? 0)}</span>
                      </div>
                      <div className="flex justify-between gap-16 text-sm text-muted-foreground">
                        <span>Total Milestones</span>
                        <span className={Math.abs(totalAmount - (clientProjects[0]?.totalValue ?? 0)) > 0.01 ? "text-amber-600 font-medium" : ""}>
                          {formatCurrency(totalAmount)}
                          {Math.abs(totalAmount - (clientProjects[0]?.totalValue ?? 0)) > 0.01 && (
                            <span className="ml-1.5 text-xs">
                              ({totalAmount < (clientProjects[0]?.totalValue ?? 0) ? "-" : "+"}{formatCurrency(Math.abs(totalAmount - (clientProjects[0]?.totalValue ?? 0)))})
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                    {role === "admin" && (
                    <Button size="sm" onClick={() => { setNewPayment(EMPTY_PAYMENT); setAddPaymentOpen(true); }}>
                      <Plus className="h-4 w-4 mr-1.5" />
                      Add Milestone
                    </Button>
                    )}
                  </div>
                </>
              );
            })()}
          </DialogContent>
        </Dialog>

        {/* Delete Milestone Confirmation */}
        <AlertDialog open={!!pendingDeletePayment} onOpenChange={(o) => { if (!o) setPendingDeletePayment(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Milestone?</AlertDialogTitle>
              <AlertDialogDescription>
                "{pendingDeletePayment?.label}" will be permanently removed. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  if (!pendingDeletePayment) return;
                  await projectPaymentsAPI.delete(pendingDeletePayment.id);
                  setClientPayments((prev) => prev.filter((p) => p.id !== pendingDeletePayment.id));
                  toast.success("Milestone removed");
                  setPendingDeletePayment(null);
                }}
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Delete Note Confirmation */}
        <AlertDialog open={!!pendingDeleteNote} onOpenChange={(o) => { if (!o) setPendingDeleteNote(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Note?</AlertDialogTitle>
              <AlertDialogDescription>This note will be permanently removed. This cannot be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={async () => { if (!pendingDeleteNote) return; await notesAPI.delete(pendingDeleteNote); setPendingDeleteNote(null); loadNotes(); }}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Delete File Confirmation */}
        <AlertDialog open={!!pendingDeleteFile} onOpenChange={(o) => { if (!o) setPendingDeleteFile(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete File?</AlertDialogTitle>
              <AlertDialogDescription>"{pendingDeleteFile?.name}" will be permanently removed. This cannot be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={async () => { if (!pendingDeleteFile) return; await handleDeletePhoto(pendingDeleteFile.id, pendingDeleteFile.url, pendingDeleteFile.name); setPendingDeleteFile(null); }}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Investment Statement Preview Dialog */}
        <Dialog open={statementPreviewOpen} onOpenChange={setStatementPreviewOpen}>
          <DialogContent className="flex flex-col p-0 gap-0" style={{ width: 700, maxWidth: "95vw", height: "90vh" }}>
            {/* Header */}
            <div className="px-5 py-3 border-b shrink-0">
              <h2 className="text-sm font-semibold">Investment Statement Preview</h2>
              <p className="text-xs text-muted-foreground">{`${client.first_name ?? ""} ${client.last_name ?? ""}`.trim() || client.company}</p>
            </div>
            {/* Scrollable preview — shows real page images */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden bg-[#525659] p-4">
              {previewRendering ? (
                <div className="flex flex-col items-center justify-center h-full gap-3 text-white/70">
                  <Loader2 className="h-7 w-7 animate-spin" />
                  <span className="text-sm">Generating preview…</span>
                </div>
              ) : previewPages.length > 0 ? (
                <div className="flex flex-col items-center gap-4">
                  {previewPages.map((src, i) => (
                    <div key={i} className="w-full" style={{ maxWidth: 560 }}>
                      {previewPages.length > 1 && (
                        <p className="text-xs text-white/50 mb-1 text-center">Page {i + 1} of {previewPages.length}</p>
                      )}
                      <img src={src} alt={`Page ${i + 1}`} style={{ width: "100%", display: "block", boxShadow: "0 4px 24px rgba(0,0,0,0.5)" }} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-center h-full text-white/50 text-sm">
                  Failed to generate preview.
                </div>
              )}
            </div>
            {/* Footer actions */}
            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t shrink-0">
              <Button variant="outline" size="sm" onClick={() => setStatementPreviewOpen(false)}>Close</Button>
              <Button
                size="sm"
                disabled={downloadingStatement}
                onClick={handleDownloadStatement}
              >
                {downloadingStatement ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileDown className="h-4 w-4 mr-1.5" />}
                Download PDF
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Add Payment Dialog */}
        <Dialog open={addPaymentOpen} onOpenChange={(o) => { setAddPaymentOpen(o); if (!o) setNewPayment(EMPTY_PAYMENT); }}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Add Payment Milestone</DialogTitle>
              <DialogDescription>Add a progress payment from the signed contract.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 px-6 py-4">
              <div className="space-y-1.5"><Label>Label</Label><Input placeholder="e.g. Deposit, Progress Payment, Final" value={newPayment.label} onChange={(e) => setNewPayment((p) => ({ ...p, label: e.target.value }))} /></div>
              <div className="space-y-1.5">
                <Label>Amount ($)</Label>
                <Input type="number" placeholder="0.00" value={newPayment.amount} onChange={(e) => setNewPayment((p) => ({ ...p, amount: e.target.value }))} />
                {newPayment.stripe_fee_enabled && parseFloat(newPayment.amount) > 0 && (() => {
                  const base = parseFloat(newPayment.amount) || 0;
                  const fee = Math.round((base * 0.029 + 0.30) * 100) / 100;
                  return <p className="text-xs text-muted-foreground">Client pays: <span className="font-semibold text-foreground">{formatCurrency(base + fee)}</span> (base {formatCurrency(base)} + CC fee {formatCurrency(fee)})</p>;
                })()}
              </div>
              <div className="space-y-1.5"><Label>Due Date</Label><Input type="date" value={newPayment.due_date} onChange={(e) => setNewPayment((p) => ({ ...p, due_date: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Notes</Label><Input placeholder="Optional note" value={newPayment.notes} onChange={(e) => setNewPayment((p) => ({ ...p, notes: e.target.value }))} /></div>
              <div className="flex items-center gap-2.5 pt-1">
                <input type="checkbox" id="new-stripe-fee" className="h-4 w-4 accent-primary cursor-pointer"
                  checked={newPayment.stripe_fee_enabled}
                  onChange={(e) => setNewPayment((p) => ({ ...p, stripe_fee_enabled: e.target.checked }))} />
                <label htmlFor="new-stripe-fee" className="text-sm font-medium cursor-pointer">Pass CC processing fee to client (2.9% + $0.30)</label>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddPaymentOpen(false)}>Cancel</Button>
              <Button disabled={savingPayment || !newPayment.label || !newPayment.amount} onClick={async () => {
                if (!client) return;
                const project = clientProjects[0];
                if (!project?.id) { toast.error("No project found — create a project first before adding milestones."); return; }
                setSavingPayment(true);
                try {
                  const baseAmt = parseFloat(newPayment.amount) || 0;
                  const feeAmt = newPayment.stripe_fee_enabled ? Math.round((baseAmt * 0.029 + 0.30) * 100) / 100 : 0;
                  const totalAmt = baseAmt + feeAmt;
                  const created = await projectPaymentsAPI.create({
                    project_id: project.id,
                    client_id: client.id,
                    label: newPayment.label,
                    amount: totalAmt,
                    base_amount: baseAmt,
                    stripe_fee_enabled: newPayment.stripe_fee_enabled,
                    due_date: newPayment.due_date || undefined,
                    notes: newPayment.notes || undefined,
                    sort_order: clientPayments.length,
                  });
                  setClientPayments((prev) => [...prev, created]);
                  setAddPaymentOpen(false);
                  toast.success("Payment added.");
                } catch (err: any) {
                  toast.error(err.message || "Failed to add payment.");
                } finally { setSavingPayment(false); }
              }}>
                {savingPayment ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add Payment"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Hidden statement export — always rendered while payment modal is open for instant capture */}
        {paymentTrackingOpen && (
          <div style={{ position: "absolute", left: -9999, top: 0, pointerEvents: "none", opacity: 0 }}>
            <PaymentStatementExport
              payments={clientPayments}
              client={client}
              project={clientProjects[0] ?? null}
            />
          </div>
        )}

        {/* Mark as Paid Dialog */}
        <Dialog open={!!markPaidOpen} onOpenChange={(o) => { if (!o) { setMarkPaidOpen(null); setPaidForm({ payment_method: "", notes: "", paid_date: new Date().toISOString().split("T")[0] }); } }}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Mark as Paid</DialogTitle>
              <DialogDescription>{markPaidOpen?.label} — {formatCurrency(markPaidOpen?.amount ?? 0)}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 px-6 py-4">
              <div className="space-y-1.5"><Label>Date Paid <span className="text-destructive">*</span></Label><Input type="date" value={paidForm.paid_date} onChange={(e) => setPaidForm((p) => ({ ...p, paid_date: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Payment Method</Label><Input placeholder="e.g. Check #1042, ACH #8829, Cash" value={paidForm.payment_method} onChange={(e) => setPaidForm((p) => ({ ...p, payment_method: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Notes (optional)</Label><Input placeholder="Any additional notes" value={paidForm.notes} onChange={(e) => setPaidForm((p) => ({ ...p, notes: e.target.value }))} /></div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setMarkPaidOpen(null)}>Cancel</Button>
              <Button disabled={savingPayment} onClick={async () => {
                if (!markPaidOpen) return;
                setSavingPayment(true);
                try {
                  const { data: { user } } = await supabase.auth.getUser();
                  const updated = await projectPaymentsAPI.update(markPaidOpen.id, { is_paid: true, paid_date: paidForm.paid_date || new Date().toISOString().split("T")[0], payment_method: paidForm.payment_method || null, notes: paidForm.notes || null, paid_by: user?.id ?? null });
                  setClientPayments((prev) => prev.map((p) => p.id === markPaidOpen.id ? { ...p, ...updated } : p));

                  setMarkPaidOpen(null);
                  activityLogAPI.create({ client_id: id!, action_type: "payment_received", description: `Payment marked as paid: ${markPaidOpen.label}${markPaidOpen.amount ? ` — $${Number(markPaidOpen.amount).toLocaleString()}` : ""}` }).then(loadActivityLog).catch(() => {});
                  toast.success("Payment marked as paid.");
                } catch (err: any) {
                  toast.error(err.message || "Failed to update payment.");
                } finally { setSavingPayment(false); }
              }}>
                {savingPayment ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm Paid"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit Payment Dialog */}
        <Dialog open={editPaymentOpen} onOpenChange={(o) => { setEditPaymentOpen(o); if (!o) setEditPayment(null); }}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Edit Milestone</DialogTitle>
              <DialogDescription>Update this payment milestone.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3 px-6 py-4">
              <div className="space-y-1.5"><Label>Label</Label><Input value={editPayment?.label ?? ""} onChange={(e) => setEditPayment((p: any) => ({ ...p, label: e.target.value }))} /></div>
              <div className="space-y-1.5">
                <Label>Amount ($) {editPayment?.stripe_fee_enabled ? <span className="text-xs font-normal text-muted-foreground ml-1">— enter base (fee auto-added)</span> : ""}</Label>
                <Input type="number" value={editPayment?.stripe_fee_enabled ? (editPayment?.base_amount ?? editPayment?.amount ?? "") : (editPayment?.amount ?? "")}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editPayment?.stripe_fee_enabled) {
                      const base = parseFloat(val) || 0;
                      const fee = Math.round((base * 0.029 + 0.30) * 100) / 100;
                      setEditPayment((p: any) => ({ ...p, base_amount: val, amount: String(base + fee) }));
                    } else {
                      setEditPayment((p: any) => ({ ...p, amount: val, base_amount: val }));
                    }
                  }} />
                {editPayment?.stripe_fee_enabled && parseFloat(editPayment?.base_amount ?? editPayment?.amount ?? 0) > 0 && (() => {
                  const base = parseFloat(editPayment?.base_amount ?? editPayment?.amount ?? 0) || 0;
                  const fee = Math.round((base * 0.029 + 0.30) * 100) / 100;
                  return <p className="text-xs text-muted-foreground">Client pays: <span className="font-semibold text-foreground">{formatCurrency(base + fee)}</span> (base {formatCurrency(base)} + CC fee {formatCurrency(fee)})</p>;
                })()}
              </div>
              <div className="space-y-1.5"><Label>Due Date</Label><Input type="date" value={editPayment?.due_date ?? ""} onChange={(e) => setEditPayment((p: any) => ({ ...p, due_date: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Notes</Label><Input placeholder="Optional note" value={editPayment?.notes ?? ""} onChange={(e) => setEditPayment((p: any) => ({ ...p, notes: e.target.value }))} /></div>
              <div className="flex items-center gap-2.5">
                <input type="checkbox" id="edit-is-deposit" className="h-4 w-4 accent-primary"
                  checked={editPayment?.is_deposit ?? false}
                  onChange={(e) => setEditPayment((p: any) => ({ ...p, is_deposit: e.target.checked }))} />
                <label htmlFor="edit-is-deposit" className="text-sm font-medium cursor-pointer">Mark as deposit milestone</label>
              </div>
              <div className="flex items-center gap-2.5">
                <input type="checkbox" id="edit-stripe-fee" className="h-4 w-4 accent-primary cursor-pointer"
                  checked={editPayment?.stripe_fee_enabled ?? false}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    const curAmt = parseFloat(editPayment?.base_amount ?? editPayment?.amount ?? 0) || 0;
                    const fee = enabled ? Math.round((curAmt * 0.029 + 0.30) * 100) / 100 : 0;
                    setEditPayment((p: any) => ({ ...p, stripe_fee_enabled: enabled, base_amount: String(curAmt), amount: String(curAmt + fee) }));
                  }} />
                <label htmlFor="edit-stripe-fee" className="text-sm font-medium cursor-pointer">Pass CC processing fee to client (2.9% + $0.30)</label>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditPaymentOpen(false)}>Cancel</Button>
              <Button disabled={savingPayment} onClick={async () => {
                if (!editPayment) return;
                setSavingPayment(true);
                try {
                  const baseAmt = parseFloat(editPayment.base_amount ?? editPayment.amount) || 0;
                  const feeAmt = editPayment.stripe_fee_enabled ? Math.round((baseAmt * 0.029 + 0.30) * 100) / 100 : 0;
                  const totalAmt = editPayment.stripe_fee_enabled ? baseAmt + feeAmt : parseFloat(editPayment.amount) || 0;
                  const updated = await projectPaymentsAPI.update(editPayment.id, {
                    label: editPayment.label,
                    amount: totalAmt,
                    base_amount: baseAmt,
                    stripe_fee_enabled: editPayment.stripe_fee_enabled ?? false,
                    due_date: editPayment.due_date || undefined,
                    notes: editPayment.notes || undefined,
                    is_deposit: editPayment.is_deposit ?? false,
                  });
                  setClientPayments((prev) => prev.map((p) => p.id === editPayment.id ? { ...p, ...updated } : p));
                  setEditPaymentOpen(false);
                  activityLogAPI.create({ client_id: id!, action_type: "payment_milestone_added", description: `Payment milestone updated: "${editPayment.label}" — $${totalAmt.toLocaleString()}` }).then(loadActivityLog).catch(() => {});
                  toast.success("Milestone updated");
                } catch (err: any) {
                  toast.error(err.message || "Failed to update");
                } finally { setSavingPayment(false); }
              }}>
                {savingPayment ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save Changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>


      </div>

      <EmailTemplatesDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        client={{ ...client, project_start_date: clientProjects[0]?.start_date ?? null, project_end_date: clientProjects[0]?.end_date ?? null }}
        proposals={clientProposals}
        onSent={loadActivityLog}
      />
      <DocuSignDialog
        open={docusignDialogOpen}
        onOpenChange={setDocusignDialogOpen}
        client={client}
        onSent={async (envelopeId: string) => {
          const sentDate = new Date().toISOString();
          await supabase.from("clients").update({
            docusign_status: "preparing",
            docusign_sent_date: sentDate,
            docusign_envelope_id: envelopeId,
          }).eq("id", client.id);
          setClient((prev: any) => ({ ...prev, docusign_status: "preparing", docusign_sent_date: sentDate, docusign_envelope_id: envelopeId }));
          const sentDateLabel = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
          const clientLabel = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim() || client.company || "client";
          activityLogAPI.create({ client_id: client.id, action_type: "docusign_sent", description: `DocuSign contract sent to ${clientLabel}||Email: ${client.email || "—"}\nDate: ${sentDateLabel}\nEnvelope ID: ${envelopeId}` }).then(loadActivityLog).catch(() => {});
          // SMS + email alert to client
          supabase.functions.invoke("send-portal-notification", {
            body: { client_id: client.id, type: "contract_ready" },
          }).catch(() => {});
        }}
      />
      <DocuSignDialog
        open={certDocusignDialogOpen}
        onOpenChange={setCertDocusignDialogOpen}
        client={client}
        documentType="certificate"
        onSent={async (envelopeId: string) => {
          const sentDate = new Date().toISOString();
          await supabase.from("clients").update({
            cert_docusign_status: "preparing",
            cert_docusign_sent_date: sentDate,
            cert_docusign_envelope_id: envelopeId,
          }).eq("id", client.id);
          setClient((prev: any) => ({ ...prev, cert_docusign_status: "preparing", cert_docusign_sent_date: sentDate, cert_docusign_envelope_id: envelopeId }));
          const sentDateLabel = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
          const clientLabel = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim() || client.company || "client";
          activityLogAPI.create({ client_id: client.id, action_type: "cert_docusign_sent", description: `Certificate of Completion sent to ${clientLabel}||Email: ${client.email || "—"}\nDate: ${sentDateLabel}\nEnvelope ID: ${envelopeId}` }).then(loadActivityLog).catch(() => {});
        }}
      />
      <DocuSignDialog
        open={subDocusignDialogOpen}
        onOpenChange={setSubDocusignDialogOpen}
        client={client}
        project={clientProjects[0]}
        documentType="subcontractor"
        signerName={clientProjects[0]?.foremanName || ""}
        signerEmail={clientProjects[0]?.foremanEmail || ""}
        onSent={async (envelopeId: string) => {
          const sentDate = new Date().toISOString();
          await supabase.from("clients").update({
            sub_docusign_status: "preparing",
            sub_docusign_sent_date: sentDate,
            sub_docusign_envelope_id: envelopeId,
          }).eq("id", client.id);
          setClient((prev: any) => ({ ...prev, sub_docusign_status: "preparing", sub_docusign_sent_date: sentDate, sub_docusign_envelope_id: envelopeId }));
          const sentDateLabel = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
          const foremanLabel = clientProjects[0]?.foremanName || "foreman";
          activityLogAPI.create({ client_id: client.id, action_type: "sub_docusign_sent", description: `Subcontractor Agreement sent to ${foremanLabel}||Email: ${clientProjects[0]?.foremanEmail || "—"}\nDate: ${sentDateLabel}\nEnvelope ID: ${envelopeId}` }).then(loadActivityLog).catch(() => {});
        }}
      />
      <AppointmentDialog
        open={appointmentDialogOpen}
        onOpenChange={setAppointmentDialogOpen}
        client={client}
        onAppointmentScheduled={handleAppointmentScheduled}
      />
      <AppointmentDialog
        open={!!rescheduleTarget}
        onOpenChange={(o) => { if (!o) setRescheduleTarget(null); }}
        client={client}
        mode="reschedule"
        existingAppointment={rescheduleTarget}
        onAppointmentScheduled={handleAppointmentScheduled}
      />

      {/* ── Note Detail Sheet ── */}
      <Sheet open={!!selectedNote} onOpenChange={(o) => { if (!o) setSelectedNote(null); }}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col p-0">
          <SheetHeader className="px-6 py-4 border-b">
            <SheetTitle className="flex items-center gap-2">
              <StickyNote className="h-4 w-4 text-amber-500" />
              Note
              {selectedNote?.is_system_generated && (
                <span className="text-xs font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded">System</span>
              )}
            </SheetTitle>
            <p className="text-xs text-gray-900 font-medium">
              {selectedNote && new Date(selectedNote.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
            </p>
          </SheetHeader>

          <div className="flex flex-col flex-1 min-h-0">
            {/* Content display — top 70% */}
            <div className="overflow-y-auto thin-scroll px-6 py-4 border-b min-h-0" style={{ flex: "7 7 0" }}>
              {selectedNote?.is_system_generated ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-4">
                  <p className="text-[11px] font-bold text-blue-600 uppercase tracking-widest mb-4">
                    {editingNoteContent.split("\n")[0]}
                  </p>
                  <div className="space-y-3">
                    {editingNoteContent.split("\n").slice(1).filter(Boolean).map((line, i) => {
                      const colonIdx = line.indexOf(":");
                      if (colonIdx > 0) {
                        const label = line.substring(0, colonIdx).trim();
                        const value = line.substring(colonIdx + 1).trim();
                        return (
                          <div key={i}>
                            <p className="text-xs text-gray-500 mb-0.5">{label}</p>
                            <p className="text-sm font-semibold text-gray-900">{value}</p>
                          </div>
                        );
                      }
                      return <p key={i} className="text-sm text-gray-900">{line}</p>;
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
                  <p className="text-sm whitespace-pre-wrap leading-relaxed text-gray-900">{editingNoteContent}</p>
                </div>
              )}
            </div>

            {/* Edit area — bottom 30% (team notes only) */}
            {!selectedNote?.is_system_generated && (
              <div className="px-6 py-4 flex flex-col gap-2 min-h-0" style={{ flex: "3 3 0" }}>
                <p className="text-xs text-gray-500 font-medium">Edit Note</p>
                <Textarea
                  className="flex-1 text-sm resize-none bg-white border-gray-200 text-gray-900 focus-visible:border-blue-400 focus-visible:ring-0 focus-visible:ring-offset-0"
                  value={editingNoteContent}
                  onChange={(e) => setEditingNoteContent(e.target.value)}
                  placeholder="Note content…"
                />
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t flex justify-between gap-2">
            <div>
              {selectedNote?.is_system_generated && can("can_delete_notes") && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => { setPendingDeleteNote(selectedNote.id); setSelectedNote(null); }}
                >
                  Delete
                </Button>
              )}
            </div>
            <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setSelectedNote(null)}>
              {selectedNote?.is_system_generated ? "Close" : "Cancel"}
            </Button>
            {!selectedNote?.is_system_generated && (
              <Button
                size="sm"
                disabled={savingNoteEdit || !editingNoteContent.trim()}
                onClick={async () => {
                  if (!selectedNote || !editingNoteContent.trim()) return;
                  setSavingNoteEdit(true);
                  await supabase.from("client_notes").update({ content: editingNoteContent.trim() }).eq("id", selectedNote.id);
                  setSavingNoteEdit(false);
                  setSelectedNote(null);
                  loadNotes();
                }}
              >
                {savingNoteEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
              </Button>
            )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* ── Appointment History Sheet ── */}
      <Sheet open={appointmentHistoryOpen} onOpenChange={setAppointmentHistoryOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col p-0">
          <SheetHeader className="px-6 py-4 border-b">
            <SheetTitle className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4" />
              Appointment History
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                ({clientAppointments.length})
              </span>
            </SheetTitle>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
            {clientAppointments.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-muted-foreground">
                <Calendar className="h-10 w-10 mb-3 opacity-20" />
                <p className="text-sm font-medium">No appointments yet</p>
                <p className="text-xs mt-1">Schedule one from the Actions menu.</p>
              </div>
            ) : (
              clientAppointments.map((appt) => {
                const isPast = appt.appointment_date
                  ? parseApptDate(appt.appointment_date) < new Date()
                  : false;
                const dateLabel = appt.appointment_date
                  ? parseApptDate(appt.appointment_date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
                  : "—";
                const timeRange = [appt.appointment_time, appt.end_time].filter(Boolean).map(formatApptTime).join(" – ");

                return (
                  <div key={appt.id} className="border rounded-lg p-4 space-y-3">
                    {/* Header row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{appt.title || "Appointment"}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {dateLabel}{timeRange ? ` · ${timeRange}` : ""}
                        </p>
                        {appt.assigned_to_profile && (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-xs text-muted-foreground">Assigned to {appt.assigned_to_profile.first_name} {appt.assigned_to_profile.last_name}</span>
                            {appt.assigned_to_profile.role === "sales_rep" && (
                              <span className="inline-flex items-center rounded-full border border-purple-300 bg-purple-50 px-1.5 py-0 text-[10px] font-medium text-purple-700">Sales Rep</span>
                            )}
                            {appt.assigned_to_profile.role === "admin" && (
                              <span className="inline-flex items-center rounded-full border border-blue-300 bg-blue-50 px-1.5 py-0 text-[10px] font-medium text-blue-700">Admin</span>
                            )}
                            {appt.assigned_to_profile.role === "project_manager" && (
                              <span className="inline-flex items-center rounded-full border border-green-300 bg-green-50 px-1.5 py-0 text-[10px] font-medium text-green-700">PM</span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0">
                        {appt.is_met ? (
                          <Badge className="bg-green-500 text-white text-[10px] px-2">Met</Badge>
                        ) : isPast ? (
                          <Badge className="bg-amber-500 text-white text-[10px] px-2">Pending Update</Badge>
                        ) : (
                          <Badge className="bg-blue-500 text-white text-[10px] px-2">Scheduled</Badge>
                        )}
                      </div>
                    </div>

                    {/* Notes */}
                    {appt.notes && (
                      <p className="text-xs text-muted-foreground bg-muted/50 rounded px-3 py-2 italic">
                        {appt.notes}
                      </p>
                    )}

                    {/* Met timestamp */}
                    {appt.is_met && appt.met_at && (
                      <p className="text-xs text-green-600 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        Marked as met {new Date(appt.met_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    )}

                    {/* Action row */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {/* {appt.google_meet_link && (
                        <a href={appt.google_meet_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-md transition-colors no-underline">
                          <Video className="h-3 w-3" />Join Google Meet
                        </a>
                      )} */}
                      {appt.google_event_html_link && (
                        <a
                          href={appt.google_event_html_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border px-2.5 py-1 rounded-md transition-colors no-underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          View in Calendar
                        </a>
                      )}
                      {!appt.is_met && isPast && (
                        <button
                          onClick={() => handleMarkIndividualAsMet(appt.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-green-700 bg-green-50 hover:bg-green-100 border border-green-200 px-2.5 py-1 rounded-md transition-colors"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Mark as Met
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t">
            <button
              onClick={() => { setAppointmentHistoryOpen(false); setAppointmentDialogOpen(true); }}
              className="w-full flex items-center justify-center gap-2 text-sm font-medium border rounded-lg py-2.5 hover:bg-accent transition-colors"
            >
              <Calendar className="h-4 w-4" />
              Schedule New Appointment
            </button>
          </div>
        </SheetContent>
      </Sheet>


      {/* Scheduled Gate — missing contact info */}
      <Dialog open={scheduledGateOpen} onOpenChange={setScheduledGateOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Contact Info Required</DialogTitle>
            <DialogDescription>
              All contact information must be on file before moving a lead to Scheduled.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <p className="text-sm text-muted-foreground">The following fields are required:</p>
            <ul className="text-sm space-y-1">
              {[
                { label: "First Name", value: client?.first_name },
                { label: "Phone",      value: client?.phone },
                { label: "Email",      value: client?.email },
                { label: "Address",    value: client?.address },
              ].map(({ label, value }) => (
                <li key={label} className={`flex items-center gap-2 ${value?.trim() ? "text-green-700" : "text-red-600"}`}>
                  {value?.trim() ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {label}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground pt-1">Edit the client's profile to fill in the missing fields, then move to Scheduled.</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setScheduledGateOpen(false)}>Close</Button>
            <Button size="sm" onClick={() => { setScheduledGateOpen(false); setEditClientOpen(true); }}>Edit Client</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Selling Gate — no appointment warning */}
      <Dialog open={sellingGateOpen} onOpenChange={setSellingGateOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>No Appointment Scheduled</DialogTitle>
            <DialogDescription>
              This client has no appointment on record. It's recommended to schedule a meeting before moving to Selling.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg p-3">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-sm text-amber-800">Moving to Selling without an appointment means no meeting has been recorded for this client.</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => { setSellingGateOpen(false); setAppointmentDialogOpen(true); }}>
              <Calendar className="h-3.5 w-3.5 mr-1.5" />
              Schedule Appointment
            </Button>
            <Button size="sm" onClick={() => { setSellingGateOpen(false); setSellingProbability(""); setSellingCloseDate(""); setSellingModalOpen(true); }}>
              Move Anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Completed Gate — unpaid milestones warning */}
      {/* Move to Completed Modal */}
      <MoveToCompletedModal
        open={completedModalOpen}
        onOpenChange={setCompletedModalOpen}
        client={client}
        project={clientProjects[0] ?? null}
        onSuccess={() => {
          const clientName = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim();
          Promise.all([
            clientsAPI.getById(id!),
            projectsAPI.getAll(),
            projectPaymentsAPI.getByClient(id!),
          ]).then(([clientData, allProjects, payments]) => {
            setClient(clientData);
            setClientProjects(allProjects.filter((p: any) => p.client_id === id));
            setClientPayments(payments);
          }).catch(console.error);
          loadActivityLog();
          supabase
            .from("client_portal_tokens")
            .update({ is_active: false, revoked_at: new Date().toISOString() })
            .eq("client_id", client.id)
            .eq("is_active", true)
            .then(() => {});
          notificationsAPI.create({
            type: "project_completed",
            title: "Project Completed",
            message: `${clientName}'s project has been marked as completed.`,
            link: `/clients/${client.id}`,
            metadata: { client_id: client.id },
          }).catch(() => {});
        }}
        onSendCertificate={() => setCertDocusignDialogOpen(true)}
        userRole={role}
      />

      {/* Backward Stage Move — Confirmation */}
      <Dialog open={backwardConfirmOpen} onOpenChange={setBackwardConfirmOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Move Stage Backward?</DialogTitle>
            <DialogDescription>
              You're moving this client back to <span className="font-semibold capitalize">{backwardTargetStatus}</span>. This will update their pipeline stage.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="space-y-2">
              <label className="text-sm font-medium">Reason <span className="text-destructive">*</span></label>
              <input
                className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring ${backwardReasonError ? "border-red-500" : ""}`}
                placeholder="e.g. Client requested more time, proposal revision needed…"
                value={backwardReason}
                onChange={(e) => { setBackwardReason(e.target.value); if (e.target.value.trim()) setBackwardReasonError(false); }}
              />
              {backwardReasonError && <p className="text-xs text-red-500">A reason is required.</p>}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => { setBackwardConfirmOpen(false); setBackwardReasonError(false); }}>
              Cancel
            </Button>
            <Button size="sm" onClick={async () => {
              if (!backwardReason.trim()) { setBackwardReasonError(true); return; }
              setBackwardConfirmOpen(false);
              setBackwardReasonError(false);
              if (backwardTargetStatus.toLowerCase() === "sold") justMovedToSoldRef.current = true;
              await handleStatusChange(backwardTargetStatus, true);
              activityLogAPI.create({
                client_id: client.id,
                action_type: "note_added",
                description: `Stage moved back to ${backwardTargetStatus}: ${backwardReason.trim()}`,
              }).then(loadActivityLog).catch(() => {});
              setBackwardReason("");
            }}>
              Yes, Move Back
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move to Sold Modal */}
      <MoveToSoldModal
        open={soldModalOpen}
        onOpenChange={setSoldModalOpen}
        client={client}
        project={clientProjects[0] ?? null}
        hasProposal={clientProposals.length > 0}
        onSuccess={() => {
          justMovedToSoldRef.current = true;
          Promise.all([
            clientsAPI.getById(id!),
            projectsAPI.getAll(),
          ]).then(([clientData, allProjects]) => {
            setClient(clientData);
            setClientProjects(allProjects.filter((p: any) => p.client_id === id));
          }).catch(console.error);
          loadActivityLog();
        }}
      />

      {/* Move to Active Modal */}
      <MoveToActiveModal
        open={activeModalOpen}
        onOpenChange={setActiveModalOpen}
        client={client}
        project={clientProjects[0] ?? null}
        acceptedProposal={clientProposals.find((p: any) => p.status === "accepted") ?? null}
        existingDeposit={clientPayments.find((p: any) => p.project_id === clientProjects[0]?.id && (p.is_deposit || p.label === "Deposit") && p.is_paid) ?? null}
        onSuccess={() => {
          const clientName = `${client.first_name ?? ""} ${client.last_name ?? ""}`.trim();
          Promise.all([
            clientsAPI.getById(id!),
            projectsAPI.getAll(),
            projectPaymentsAPI.getByClient(id!),
          ]).then(([clientData, allProjects, payments]) => {
            setClient(clientData);
            setClientProjects(allProjects.filter((p: any) => p.client_id === id));
            setClientPayments(payments);
          }).catch(console.error);
          loadActivityLog();
          notificationsAPI.create({
            type: "project_active",
            title: "Project Started",
            message: `${clientName} moved to Active — project is now underway.`,
            link: `/clients/${client.id}`,
            metadata: { client_id: client.id },
          }).catch(() => {});
        }}
      />

      {/* Edit Client Dialog */}
      {(() => {
        const ec = clientForm;
        const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
        const isValidPhone = (v: string) => v.replace(/\D/g, "").length >= 7;
        const fnErr    = !(ec.first_name ?? "").trim() && !(ec.company ?? "").trim() ? "First name or company is required." : (ec.first_name ?? "").trim().length > 0 && (ec.first_name ?? "").trim().length < 2 ? "Min 2 characters." : "";
        const emailErr   = !(ec.email ?? "").trim() ? "Email is required." : !isValidEmail((ec.email ?? "").trim()) ? "Enter a valid email address." : "";
        const badExtra = invalidEmails(ec.additional_emails);
        const extraEmailErr = badExtra.length > 0 ? `Not a valid email: ${badExtra.join(", ")}` : "";
        const phoneErr   = !(ec.phone ?? "").trim() ? "Phone is required." : !isValidPhone(ec.phone ?? "") ? "Enter a valid phone number (min 7 digits)." : "";
        const addressErr = !(ec.address ?? "").trim() ? "Address is required." : (ec.address ?? "").trim().length < 5 ? "Address must be at least 5 characters." : "";
        const zipErr     = (ec.zip ?? "").trim() && (ec.zip ?? "").trim().length < 4 ? "ZIP must be at least 4 characters." : "";
        const hasErr = !!fnErr || !!emailErr || !!extraEmailErr || !!phoneErr || !!addressErr || !!zipErr;
        const t = editClientTouched;
        return (
          <Dialog open={editClientOpen} onOpenChange={(open) => { setEditClientOpen(open); if (!open) { setEditClientTouched(false); setClientForm({}); } }}>
            <DialogContent className="sm:max-w-[480px]">
              <DialogHeader>
                <DialogTitle>Edit Client</DialogTitle>
                <DialogDescription>Update contact information for this client.</DialogDescription>
              </DialogHeader>
              <DialogBody className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>First Name <span className="text-destructive">*</span></Label>
                    <Input value={ec.first_name ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, first_name: e.target.value }))} className={t && fnErr ? "border-red-500" : ""} />
                    {t && fnErr && <p className="text-xs text-red-500">{fnErr}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label>Last Name</Label>
                    <Input value={ec.last_name ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, last_name: e.target.value }))} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Company</Label>
                  <Input value={ec.company ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, company: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Email <span className="text-destructive">*</span></Label>
                  <Input type="text" value={ec.email ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, email: e.target.value }))} className={t && emailErr ? "border-red-500" : ""} />
                  {t && emailErr && <p className="text-xs text-red-500">{emailErr}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label>Additional Emails</Label>
                  <Input type="text" value={ec.additional_emails ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, additional_emails: e.target.value }))} className={t && extraEmailErr ? "border-red-500" : ""} placeholder="spouse@example.com, other@example.com" />
                  {t && extraEmailErr
                    ? <p className="text-xs text-red-500">{extraEmailErr}</p>
                    : <p className="text-xs text-muted-foreground">Enter additional emails separated by a comma. Proposal emails go to all of them.</p>}
                </div>
                <div className="space-y-1.5">
                  <Label>Phone <span className="text-destructive">*</span></Label>
                  <Input type="tel" value={ec.phone ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, phone: e.target.value }))} className={t && phoneErr ? "border-red-500" : ""} placeholder="(555) 123-4567" />
                  {t && phoneErr && <p className="text-xs text-red-500">{phoneErr}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label>Street Address <span className="text-destructive">*</span></Label>
                  <Input value={ec.address ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, address: e.target.value }))} className={t && addressErr ? "border-red-500" : ""} />
                  {t && addressErr && <p className="text-xs text-red-500">{addressErr}</p>}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>City</Label>
                    <Input value={ec.city ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, city: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>State</Label>
                    <Input value={ec.state ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, state: e.target.value }))} maxLength={2} placeholder="AL" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>ZIP</Label>
                    <Input value={ec.zip ?? ""} onChange={(e) => setClientForm((f: any) => ({ ...f, zip: e.target.value }))} className={t && zipErr ? "border-red-500" : ""} placeholder="35801" />
                    {t && zipErr && <p className="text-xs text-red-500">{zipErr}</p>}
                  </div>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button variant="outline" onClick={() => { setEditClientOpen(false); setEditClientTouched(false); }}>Cancel</Button>
                <Button disabled={savingClient || (editClientTouched && hasErr)} onClick={async () => {
                  setEditClientTouched(true);
                  if (hasErr) return;
                  setSavingClient(true);
                  try {
                    // additional emails: stored as a tidy "a@x.com, b@y.com" (or null); only sent when changed so a
                    // normal edit never touches that column
                    const cleanedExtra = parseEmailList(clientForm.additional_emails).join(", ");
                    const savePayload: Record<string, unknown> = { ...clientForm, additional_emails: cleanedExtra || null };
                    if (cleanedExtra === (client.additional_emails ?? "").trim()) delete savePayload.additional_emails;
                    await clientsAPI.update(client.id, savePayload);
                    // Build a field-level diff for the activity log
                    const fieldLabels: Record<string, string> = {
                      first_name: "First Name", last_name: "Last Name", company: "Company",
                      email: "Email", additional_emails: "Additional Emails", phone: "Phone", address: "Address",
                      city: "City", state: "State", zip: "ZIP",
                    };
                    const diffLines = Object.keys(fieldLabels)
                      .filter(k => (clientForm[k] ?? "").trim() !== (client[k] ?? "").trim())
                      .map(k => `${fieldLabels[k]}: ${(client[k] ?? "—") || "—"} → ${(clientForm[k] ?? "—") || "—"}`);
                    const changedNames = Object.keys(fieldLabels)
                      .filter(k => (clientForm[k] ?? "").trim() !== (client[k] ?? "").trim())
                      .map(k => fieldLabels[k]);
                    const logDesc = changedNames.length
                      ? `Client info updated: ${changedNames.join(", ")}||${diffLines.join("\n")}`
                      : "Client info updated";
                    setClient({ ...client, ...clientForm, additional_emails: cleanedExtra || null });
                    setEditClientOpen(false);
                    setEditClientTouched(false);
                    activityLogAPI.create({ client_id: client.id, action_type: "client_updated", description: logDesc }).then(loadActivityLog).catch(() => {});
                    toast.success("Client updated.");
                  } catch (err: any) {
                    toast.error(err.message || "Failed to update client.");
                  } finally {
                    setSavingClient(false);
                  }
                }}>
                  {savingClient ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save Changes"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        );
      })()}

      {/* Intake Form — Mark Complete */}
      <Dialog open={intakeOpen} onOpenChange={(open) => {
        if (!open && intakeHasChanges()) { setIntakeUnsavedOpen(true); return; }
        setIntakeOpen(open);
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Mark Intake Form Complete</DialogTitle>
            <DialogDescription>Enter the client's responses from the Google Form, or leave fields blank to just mark as complete.</DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[65vh] overflow-y-auto thin-scroll">
            <div className="space-y-5">
              {/* Page 1 */}
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Page 1 — Contact Info</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-sm">Email</Label>
                    <Input placeholder="client@example.com" value={intakeData.email ?? ""} onChange={e => setIntakeData(p => ({ ...p, email: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm">Name</Label>
                    <Input placeholder="Full name" value={intakeData.name ?? ""} onChange={e => setIntakeData(p => ({ ...p, name: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm">Phone</Label>
                    <Input placeholder="(555) 000-0000" value={intakeData.phone ?? ""} onChange={e => setIntakeData(p => ({ ...p, phone: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm">Home Address</Label>
                    <Input placeholder="123 Main St…" value={intakeData.address ?? ""} onChange={e => setIntakeData(p => ({ ...p, address: e.target.value }))} />
                  </div>
                </div>
              </div>

              <div className="border-t" />

              {/* Page 2 */}
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Page 2 — Project Details</p>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm">Project Scope</Label>
                    <Textarea placeholder="Describe the scope of the project…" value={intakeData.project_scope ?? ""} onChange={e => setIntakeData(p => ({ ...p, project_scope: e.target.value }))} rows={3} className="resize-none text-sm" />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Project Goals</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {["Increase usable space", "Fix an existing issue", "Enhance curb appeal", "Other"].map(opt => (
                        <label key={opt} className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" className="rounded" checked={(intakeData.project_goals ?? []).includes(opt)} onChange={() => toggleIntakeCheck("project_goals", opt)} />
                          {opt}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-sm">Ideal Timeline</Label>
                      <select
                        className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                        value={intakeData.timeline ?? ""}
                        onChange={e => setIntakeData(p => ({ ...p, timeline: e.target.value }))}
                      >
                        <option value="">Select…</option>
                        <option>Within the next few weeks</option>
                        <option>Within the next month or two</option>
                        <option>ASAP</option>
                        <option>Other</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm">Budget</Label>
                      <select
                        className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                        value={intakeData.budget ?? ""}
                        onChange={e => setIntakeData(p => ({ ...p, budget: e.target.value }))}
                      >
                        <option value="">Select…</option>
                        <option>$15,000 - $30,000</option>
                        <option>$31,000 - $50,000</option>
                        <option>$50,000 - $75,000</option>
                        <option>$75,000+</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">How Did You Hear About Us?</Label>
                    <select
                      className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                      value={intakeData.referral_source ?? ""}
                      onChange={e => setIntakeData(p => ({ ...p, referral_source: e.target.value }))}
                    >
                      <option value="">Select…</option>
                      <option>Referral</option>
                      <option>Google</option>
                      <option>Yelp</option>
                      <option>Facebook/Instagram</option>
                      <option>Yard Sign</option>
                      <option>Nextdoor</option>
                      <option>HomeAdvisor/Angi</option>
                      <option>Other</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">Existing Features</Label>
                    <Textarea placeholder="Any existing hardscape, landscaping, or structures…" value={intakeData.existing_features ?? ""} onChange={e => setIntakeData(p => ({ ...p, existing_features: e.target.value }))} rows={2} className="resize-none text-sm" />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm">How Will You Be Making Your Decision?</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {["Depends on the design", "Depends on the cost", "Depends on the timing", "All of the above"].map(opt => (
                        <label key={opt} className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" className="rounded" checked={(intakeData.decision_factors ?? []).includes(opt)} onChange={() => toggleIntakeCheck("decision_factors", opt)} />
                          {opt}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {intakeHasChanges() && (
                <p className="text-xs text-amber-600 flex items-center gap-1">
                  <AlertCircle className="h-3 w-3" /> Unsaved changes — click Save to keep responses.
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              if (intakeHasChanges()) { setIntakeUnsavedOpen(true); return; }
              setIntakeOpen(false);
            }}>Cancel</Button>
            <Button disabled={savingIntake} onClick={async () => {
              setSavingIntake(true);
              try {
                const { data: { user } } = await supabase.auth.getUser();
                const now = new Date().toISOString();
                await clientsAPI.update(client!.id, {
                  intake_form_completed: true,
                  intake_form_completed_at: now,
                  intake_form_completed_by: user?.id ?? null,
                  intake_form_data: intakeData,
                });
                setClient({ ...client!, intake_form_completed: true, intake_form_completed_at: now, intake_form_data: intakeData });
                activityLogAPI.create({ client_id: client!.id, action_type: "status_changed", description: "Intake form marked as completed" }).then(loadActivityLog).catch(() => {});
                toast.success("Intake form marked complete.");
                setIntakeOpen(false);
              } catch (err: any) {
                toast.error(err.message || "Failed to save.");
              } finally {
                setSavingIntake(false);
              }
            }}>
              {savingIntake ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save & Mark Complete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Intake Form — View Responses */}
      <Dialog open={intakeViewOpen} onOpenChange={setIntakeViewOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4" />
              Intake Form Responses
            </DialogTitle>
            <DialogDescription>
              {client?.intake_form_completed_at
                ? `Completed ${new Date(client.intake_form_completed_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`
                : "Intake form responses"}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="max-h-[60vh] overflow-y-auto thin-scroll">
            {client?.intake_form_data && Object.values(client.intake_form_data).some((v: any) => v && (Array.isArray(v) ? v.length > 0 : String(v).trim())) ? (
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Contact Info</p>
                  <div className="space-y-2">
                    {([["Email", "email"], ["Name", "name"], ["Phone", "phone"], ["Address", "address"]] as const).map(([label, key]) =>
                      client.intake_form_data?.[key] ? (
                        <div key={key} className="flex gap-3 text-sm">
                          <span className="text-muted-foreground w-24 shrink-0">{label}</span>
                          <span className="font-medium">{client.intake_form_data[key]}</span>
                        </div>
                      ) : null
                    )}
                  </div>
                </div>
                <div className="border-t" />
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Project Details</p>
                  <div className="space-y-3">
                    {client.intake_form_data.project_scope && (
                      <div className="text-sm">
                        <p className="text-muted-foreground mb-1">Project Scope</p>
                        <p className="font-medium">{client.intake_form_data.project_scope}</p>
                      </div>
                    )}
                    {(client.intake_form_data.project_goals ?? []).length > 0 && (
                      <div className="text-sm">
                        <p className="text-muted-foreground mb-1">Project Goals</p>
                        <div className="flex flex-wrap gap-1">
                          {(client.intake_form_data.project_goals as string[]).map((g: string) => <Badge key={g} variant="secondary" className="text-xs">{g}</Badge>)}
                        </div>
                      </div>
                    )}
                    {client.intake_form_data.timeline && (
                      <div className="flex gap-3 text-sm">
                        <span className="text-muted-foreground w-36 shrink-0">Timeline</span>
                        <span className="font-medium">{client.intake_form_data.timeline}</span>
                      </div>
                    )}
                    {client.intake_form_data.budget && (
                      <div className="flex gap-3 text-sm">
                        <span className="text-muted-foreground w-36 shrink-0">Budget</span>
                        <span className="font-medium">{client.intake_form_data.budget}</span>
                      </div>
                    )}
                    {client.intake_form_data.referral_source && (
                      <div className="flex gap-3 text-sm">
                        <span className="text-muted-foreground w-36 shrink-0">Referral Source</span>
                        <span className="font-medium">{client.intake_form_data.referral_source}</span>
                      </div>
                    )}
                    {client.intake_form_data.existing_features && (
                      <div className="text-sm">
                        <p className="text-muted-foreground mb-1">Existing Features</p>
                        <p className="font-medium">{client.intake_form_data.existing_features}</p>
                      </div>
                    )}
                    {(client.intake_form_data.decision_factors ?? []).length > 0 && (
                      <div className="text-sm">
                        <p className="text-muted-foreground mb-1">Decision Factors</p>
                        <div className="flex flex-wrap gap-1">
                          {(client.intake_form_data.decision_factors as string[]).map((d: string) => <Badge key={d} variant="secondary" className="text-xs">{d}</Badge>)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                <ClipboardList className="h-8 w-8 mb-2 opacity-20" />
                <p className="text-sm font-medium">No responses recorded</p>
                <p className="text-xs mt-1">Form was marked complete without entering responses.</p>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="destructive" size="sm" onClick={() => { setIntakeViewOpen(false); setIntakeClearOpen(true); }}>
              Clear Responses
            </Button>
            <Button variant="outline" onClick={() => setIntakeViewOpen(false)}>Close</Button>
            <Button variant="ghost" onClick={() => { setIntakeViewOpen(false); setIntakeData(client?.intake_form_data ?? INTAKE_EMPTY); setIntakeOpen(true); }}>
              Edit Responses
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Intake Form — Unsaved Changes Warning */}
      <AlertDialog open={intakeUnsavedOpen} onOpenChange={setIntakeUnsavedOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved responses</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes. If you close now the responses you typed will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90" onClick={() => { setIntakeUnsavedOpen(false); setIntakeOpen(false); }}>
              Discard & close
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Intake Form — Undo Confirmation */}
      <AlertDialog open={intakeUndoOpen} onOpenChange={setIntakeUndoOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark intake form incomplete?</AlertDialogTitle>
            <AlertDialogDescription>
              This will mark the intake form as incomplete. The responses already saved will be kept — you can view or edit them anytime.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => {
              await clientsAPI.update(client!.id, { intake_form_completed: false, intake_form_completed_at: null, intake_form_completed_by: null });
              setClient({ ...client!, intake_form_completed: false, intake_form_completed_at: null });
              toast.success("Intake form marked incomplete. Responses preserved.");
              setIntakeUndoOpen(false);
            }}>
              Yes, mark incomplete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Intake Form — Clear Responses Confirmation */}
      <AlertDialog open={intakeClearOpen} onOpenChange={setIntakeClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all responses?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the saved intake form responses. The form will remain marked as complete but responses will be gone. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90" onClick={async () => {
              await clientsAPI.update(client!.id, { intake_form_notes: null, intake_form_data: null });
              setClient({ ...client!, intake_form_notes: null, intake_form_data: null });
              toast.success("Responses cleared.");
              setIntakeClearOpen(false);
            }}>
              Clear Responses
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Proposal Confirmation */}
      <AlertDialog open={!!proposalToDelete} onOpenChange={(open) => { if (!open) setProposalToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Proposal?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{proposalToDelete?.title}&quot;? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingProposal}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deletingProposal}
              onClick={async () => {
                setDeletingProposal(true);
                try {
                  await estimatesAPI.delete(proposalToDelete.id);
                  activityLogAPI.create({ client_id: id!, action_type: "proposal_deleted", description: `Proposal deleted: "${proposalToDelete.title}"` }).then(loadActivityLog).catch(() => {});
                  setClientProposals((prev) => prev.filter((p) => p.id !== proposalToDelete.id));
                  setProposalToDelete(null);
                } finally {
                  setDeletingProposal(false);
                }
              }}
            >
              {deletingProposal && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Map Sheet */}
      <Sheet open={mapOpen} onOpenChange={setMapOpen}>
        <SheetContent side="right" className="w-full sm:max-w-lg p-0 flex flex-col">
          <SheetHeader className="px-6 py-4 border-b">
            <SheetTitle className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              {[client.address, client.city, client.state, client.zip].filter(Boolean).join(", ")}
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1">
            <iframe
              title="Client Location"
              width="100%"
              height="100%"
              style={{ border: 0, display: "block", minHeight: "500px" }}
              loading="lazy"
              src={`https://maps.google.com/maps?q=${encodeURIComponent([client.address, client.city, client.state, client.zip].filter(Boolean).join(", "))}&output=embed`}
            />
          </div>
        </SheetContent>
      </Sheet>

      {/* Move to Selling / Update Forecast Modal */}
      <Dialog open={sellingModalOpen} onOpenChange={(o) => { setSellingModalOpen(o); if (!o) { setSellingProbability(""); setSellingCloseDate(""); } }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MoveRight className="h-5 w-5 text-primary" />
              {client?.status === "selling" ? "Update Forecast" : "Move to Selling"}
            </DialogTitle>
            <DialogDescription>
              {client?.status === "selling"
                ? `Update the forecast details for ${client?.first_name} ${client?.last_name}.`
                : `Enter the forecast details for ${client?.first_name} ${client?.last_name} before moving to Selling.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-6 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="selling-prob">Closing Probability <span className="text-destructive">*</span></Label>
              <div className="relative">
                <Input
                  id="selling-prob"
                  type="number"
                  min={1}
                  max={100}
                  placeholder="e.g. 75"
                  value={sellingProbability}
                  onChange={(e) => setSellingProbability(e.target.value)}
                  className="pr-8"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="selling-date">Est. Close Date <span className="text-destructive">*</span></Label>
              <Input
                id="selling-date"
                type="date"
                value={sellingCloseDate}
                onChange={(e) => setSellingCloseDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                Closing Probability + Est. Close Date allows our team to forecast incoming sales. Please be as accurate as possible!
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSellingModalOpen(false)}>Cancel</Button>
            <Button
              onClick={handleMoveToSelling}
              disabled={savingSelling || !sellingProbability || !sellingCloseDate}
            >
              {savingSelling ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <MoveRight className="h-4 w-4 mr-1.5" />}
              {client?.status === "selling" ? "Update" : "Move to Selling"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Discard Client Dialog */}
      <Dialog open={discardOpen} onOpenChange={(v) => {
        setDiscardOpen(v);
        if (!v) {
          setDiscardReason("");
          setDiscardNote("");
          setSelectedDiscardReasonId("");
          setCompetitorName("");
        }
      }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Archive className="h-5 w-5 text-destructive" />
              Discard Client
            </DialogTitle>
            <DialogDescription>
              {client?.first_name} {client?.last_name} will be discarded but not deleted. You can revive them at any time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-6 py-4">
            {/* Reason dropdown */}
            <div className="space-y-1.5">
              <Label>Reason <span className="text-destructive">*</span></Label>
              <Select
                value={selectedDiscardReasonId}
                onValueChange={(v) => { setSelectedDiscardReasonId(v); setDiscardNote(""); }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a reason…" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {discardReasons.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Notes — required only when reason.requires_note */}
            {(() => {
              const selectedReason = discardReasons.find((r) => r.id === selectedDiscardReasonId);
              const noteRequired = selectedReason?.requires_note ?? false;
              if (!selectedDiscardReasonId) return null;
              return (
                <div className="space-y-1.5">
                  <Label htmlFor="discard-note">
                    Notes {noteRequired && <span className="text-destructive">*</span>}
                  </Label>
                  <Textarea
                    id="discard-note"
                    placeholder={noteRequired ? "Required — explain the situation…" : "Optional — add context…"}
                    rows={3}
                    className="resize-none"
                    value={discardNote}
                    onChange={(e) => setDiscardNote(e.target.value)}
                  />
                  {noteRequired && discardNote.length > 0 && discardNote.trim().length < 5 && (
                    <p className="text-xs text-destructive">Notes must be at least 5 characters</p>
                  )}
                </div>
              );
            })()}

            {/* Competitor name — always shown, optional */}
            {selectedDiscardReasonId && (
              <div className="space-y-1.5">
                <Label htmlFor="competitor-name">Competitor <span className="text-muted-foreground text-xs">(optional)</span></Label>
                <input
                  id="competitor-name"
                  type="text"
                  className="w-full h-9 rounded-md border bg-background px-3 text-sm"
                  placeholder="Which contractor did they choose?"
                  value={competitorName}
                  onChange={(e) => setCompetitorName(e.target.value)}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => {
              setDiscardOpen(false);
              setDiscardReason("");
              setDiscardNote("");
              setSelectedDiscardReasonId("");
              setCompetitorName("");
            }}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDiscard}
              disabled={discarding || !selectedDiscardReasonId || (() => {
                const r = discardReasons.find((x) => x.id === selectedDiscardReasonId);
                return r?.requires_note ? discardNote.trim().length < 5 : false;
              })()}
            >
              {discarding ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Archive className="h-4 w-4 mr-1.5" />}
              Discard Client
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 811 Confirmation Dialog */}
      <Dialog open={call811Open} onOpenChange={(v) => { setCall811Open(v); if (!v) { setCall811Date(""); setCall811Time(""); } }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PhoneCall className="h-5 w-5 text-primary" />
              Confirm 811 Call
            </DialogTitle>
            <DialogDescription>
              Enter the date and time you called 811 to satisfy the utility location requirement.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid gap-1.5">
              <Label>Date Called <span className="text-destructive">*</span></Label>
              <Input
                type="date"
                value={call811Date}
                onChange={(e) => setCall811Date(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Time Called <span className="text-destructive">*</span></Label>
              <Input
                type="time"
                value={call811Time}
                onChange={(e) => setCall811Time(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Jonathan and the Project Manager will receive an in-app notification once confirmed.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCall811Open(false)}>Cancel</Button>
            <Button
              onClick={handleConfirm811}
              disabled={saving811 || !call811Date || !call811Time}
            >
              {saving811 ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
              Confirm & Notify Team
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign Sales Rep Dialog */}
      <Dialog open={assignRepOpen} onOpenChange={setAssignRepOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCheck className="h-4 w-4" />
              Assign Sales Rep
            </DialogTitle>
            <DialogDescription>
              Select the sales rep responsible for this client.
            </DialogDescription>
          </DialogHeader>
          <div className="px-6 py-4 space-y-3">
            <Select value={assignRepId || "none"} onValueChange={setAssignRepId}>
              <SelectTrigger>
                <SelectValue placeholder="Select sales rep..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Unassigned —</SelectItem>
                {assignRepList.map((rep: any) => (
                  <SelectItem key={rep.id} value={rep.id}>
                    {rep.first_name} {rep.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(() => {
              if (!assignRepId || assignRepId === "none") return null;
              const rep = assignRepList.find((r: any) => r.id === assignRepId);
              if (!rep || rep.commission_rate !== 0) return null;
              return (
                <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <span className="mt-0.5">⚠️</span>
                  <span><strong>{rep.first_name} {rep.last_name}</strong> has no commission rate set — their commission won't be tracked on any deal until you add a rate in <a href="/team" target="_blank" rel="noopener noreferrer" className="underline font-medium">Team settings</a>.</span>
                </div>
              );
            })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignRepOpen(false)} disabled={savingRep}>Cancel</Button>
            <Button
              disabled={savingRep}
              onClick={async () => {
                setSavingRep(true);
                try {
                  const repId = assignRepId === "none" ? null : assignRepId;
                  const repName = assignRepList.find((r: any) => r.id === repId);
                  const repLabel = repName ? `${repName.first_name} ${repName.last_name}` : "Unassigned";
                  if (clientProjects.length > 0) {
                    await projectsAPI.update(clientProjects[0].id, { sales_rep_id: repId });
                  } else {
                    await clientsAPI.assignSalesRep(client.id, repId);
                  }
                  activityLogAPI.create({ client_id: client.id, action_type: "client_updated", description: `Sales rep assigned: ${repLabel}` }).catch(() => {});
                  setClient({ ...client, sales_rep_id: repId });
                  clientsAPI.getById(id!).then(setClient).catch(() => {});
                  toast.success(`Sales rep assigned: ${repLabel}`);
                  setAssignRepOpen(false);
                } catch (err: any) {
                  toast.error(err.message || "Failed to assign sales rep");
                } finally {
                  setSavingRep(false);
                }
              }}
            >
              {savingRep ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Project Dialog */}
      {editingProject && (
        <EditProjectDialog
          open={editProjectOpen}
          onOpenChange={setEditProjectOpen}
          project={editingProject}
          onSaved={() => { setEditProjectOpen(false); projectsAPI.getAll().then((all: any[]) => setClientProjects(all.filter((p: any) => p.client_id === id))); clientsAPI.getById(id!).then(setClient).catch(() => {}); }}
        />
      )}

      {/* Purchase Orders Sheet */}
      <PurchaseOrdersSheet
        open={purchaseOrdersOpen}
        onOpenChange={setPurchaseOrdersOpen}
        client={client}
        project={clientProjects[0] ?? null}
        onSave={loadActivityLog}
      />


      {/* FIO Modal */}
      <FieldInstallationOrderModal
        open={fioOpen}
        onOpenChange={setFioOpen}
        project={clientProjects[0] ? { ...clientProjects[0], client: { id: client.id, address: client.address, city: client.city, state: client.state, zip: client.zip } } : null}
        onCrewPayment={() => {
          const projectId = clientProjects[0]?.id;
          if (projectId) loadGpHealth(projectId);
          loadActivityLog();
        }}
        onFioSaved={() => {
          const projectId = clientProjects[0]?.id;
          if (projectId) loadGpHealth(projectId);
        }}
      />

      {/* Cost Attributions Sheet */}
      <CostAttributionsSheet
        open={costAttributionsOpen}
        onOpenChange={setCostAttributionsOpen}
        client={client}
        project={clientProjects[0] ?? null}
        // Same proposal loadGpHealth budgets from: the accepted one (its line items are what was sold)
        proposal={clientProposals.find((p) => p.status === "accepted") ?? null}
        gpData={clientProjects[0]?.id ? gpHealthData[clientProjects[0].id] : undefined}
        // Re-read the proposals after the actual PM hours change — the GP reload is keyed on them
        onProposalChange={() => { if (id) estimatesAPI.getByClient(id).then(setClientProposals).catch(console.error); }}
        onReceiptChange={() => {
          const projectId = clientProjects[0]?.id;
          if (projectId) loadGpHealth(projectId);
        }}
      />


      {/* Client Portal Sheet */}
      <Sheet open={portalDialogOpen} onOpenChange={(v) => { setPortalDialogOpen(v); if (!v) { setPortalToken(null); setPortalDialogTab("link"); } }}>
        <SheetContent className="w-full sm:max-w-2xl flex flex-col p-0 overflow-hidden">
          <SheetHeader className="px-6 py-5 border-b shrink-0">
            <SheetTitle className="flex items-center gap-2">
              <Globe className="h-5 w-5 text-sky-600" />
              Client Portal — {client?.first_name} {client?.last_name}
            </SheetTitle>
            <p className="text-sm text-muted-foreground mt-0.5">Manage portal link, project phases, and field updates.</p>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            <Tabs value={portalDialogTab} onValueChange={setPortalDialogTab}>
              <TabsList className="w-full grid grid-cols-3 mb-5">
                <TabsTrigger value="link">Portal Link</TabsTrigger>
                <TabsTrigger value="phases" disabled={!clientProjects[0]?.id}>Project Phases</TabsTrigger>
                <TabsTrigger value="updates" disabled={!clientProjects[0]?.id}>Field Updates</TabsTrigger>
              </TabsList>

              {/* ── Link Tab ── */}
              <TabsContent value="link">
                {portalToken ? (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 p-3 bg-muted rounded-lg border text-sm font-mono break-all">
                      <span className="flex-1 text-xs text-muted-foreground">client.butlerconstruction.co/portal/{portalToken}</span>
                      <button
                        onClick={handleCopyPortalLink}
                        className="shrink-0 p-1.5 hover:bg-accent rounded"
                        title="Copy link"
                      >
                        {portalCopied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      This link gives the client access to their project overview, payments, documents, and field updates.
                      It stays active until revoked or a new link is generated.
                    </p>
                    <div className="flex gap-2 flex-wrap">
                      <button
                        onClick={handleCopyPortalLink}
                        className="flex-1 h-9 px-4 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 flex items-center justify-center gap-2"
                      >
                        {portalCopied ? <><Check className="h-4 w-4" /> Copied!</> : <><Copy className="h-4 w-4" /> Copy Link</>}
                      </button>
                      <button
                        onClick={handleSendPortalEmail}
                        disabled={portalEmailSending}
                        className="flex-1 h-9 px-4 bg-sky-600 text-white rounded-md text-sm font-medium hover:bg-sky-700 flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {portalEmailSent ? <><Check className="h-4 w-4" /> Sent!</> : portalEmailSending ? <><RefreshCw className="h-4 w-4 animate-spin" /> Sending…</> : <><Mail className="h-4 w-4" /> Send via Email</>}
                      </button>
                      <button
                        onClick={() => setPortalEmailPreviewOpen(true)}
                        className="h-9 px-4 border rounded-md text-sm font-medium hover:bg-accent flex items-center gap-2"
                      >
                        <Eye className="h-4 w-4" /> Preview Email
                      </button>
                      <a
                        href={`https://client.butlerconstruction.co/portal/${portalToken}?preview=1`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-4 border rounded-md text-sm font-medium hover:bg-accent flex items-center gap-2"
                      >
                        <Eye className="h-4 w-4" /> View Portal
                      </a>
                    </div>
                    <div className="border-t pt-3">
                      <button
                        onClick={handleGeneratePortalToken}
                        disabled={portalGenerating}
                        className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1.5"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${portalGenerating ? "animate-spin" : ""}`} />
                        {portalGenerating ? "Regenerating…" : "Regenerate link (revokes current)"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                      No portal link exists yet. Generate one to give this client access to their project portal.
                    </p>
                    <button
                      onClick={handleGeneratePortalToken}
                      disabled={portalGenerating}
                      className="w-full h-10 bg-sky-600 text-white rounded-md text-sm font-semibold hover:bg-sky-700 flex items-center justify-center gap-2"
                    >
                      {portalGenerating
                        ? <><RefreshCw className="h-4 w-4 animate-spin" /> Generating…</>
                        : <><Globe className="h-4 w-4" /> Generate Portal Link</>}
                    </button>
                  </div>
                )}
              </TabsContent>

              {/* ── Phases Tab ── */}
              <TabsContent value="phases">
                {clientProjects[0]?.id
                  ? <PortalPhases projectId={clientProjects[0].id} />
                  : <p className="text-sm text-muted-foreground py-4 text-center">No active project found. Move this client to Active first.</p>}
              </TabsContent>

              {/* ── Field Updates Tab ── */}
              <TabsContent value="updates">
                {clientProjects[0]?.id
                  ? <PortalFieldUpdates projectId={clientProjects[0].id} />
                  : <p className="text-sm text-muted-foreground py-4 text-center">No active project found. Move this client to Active first.</p>}
              </TabsContent>
            </Tabs>
          </div>
        </SheetContent>
      </Sheet>

      {/* Portal email preview modal */}
      <Dialog open={portalEmailPreviewOpen} onOpenChange={setPortalEmailPreviewOpen}>
        <DialogContent className="flex flex-col p-0 gap-0" style={{ width: "680px", maxWidth: "95vw", height: "85vh" }}>
          <DialogHeader className="shrink-0 px-6 py-4 border-b">
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4" />
              Email Preview — Portal Access
            </DialogTitle>
            <DialogDescription>
              This is exactly what {client?.email ?? "the client"} will receive.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-hidden rounded-b-lg">
            <iframe
              srcDoc={buildPortalEmailPreviewHtml()}
              className="w-full h-full border-0"
              title="Portal Email Preview"
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Investment Statement email preview modal */}
      <Dialog open={statementEmailOpen} onOpenChange={setStatementEmailOpen}>
        <DialogContent className="flex flex-col p-0 gap-0" style={{ width: "700px", maxWidth: "95vw", height: "88vh" }}>
          <DialogHeader className="shrink-0 px-6 py-4 border-b">
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4" />
              Email Preview — Investment Statement
            </DialogTitle>
            <DialogDescription>
              This is exactly what {client?.email ?? "the client"} will receive.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-hidden">
            <iframe
              srcDoc={buildStatementEmailHtml(clientPayments)}
              className="w-full h-full border-0"
              title="Investment Statement Email Preview"
            />
          </div>
          <div className="shrink-0 px-6 py-4 border-t flex items-center justify-between gap-3 bg-background">
            <p className="text-xs text-muted-foreground">Sending to: <span className="font-medium text-foreground">{client?.email ?? "—"}</span></p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setStatementEmailOpen(false)}
                className="h-9 px-4 border rounded-md text-sm font-medium hover:bg-accent transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={async () => { await handleSendStatementEmail(); setStatementEmailOpen(false); }}
                disabled={statementEmailSending || !client?.email}
                className="h-9 px-4 bg-sky-600 text-white rounded-md text-sm font-medium hover:bg-sky-700 flex items-center gap-2 disabled:opacity-60 transition-colors"
              >
                {statementEmailSent
                  ? <><Check className="h-4 w-4" /> Sent!</>
                  : statementEmailSending
                  ? <><RefreshCw className="h-4 w-4 animate-spin" /> Sending…</>
                  : <><Mail className="h-4 w-4" /> Send with PDF Attached</>}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Image preview modal */}
      {/* Add file pop-up: kind of file + name, one file at a time */}
      <FileUploadDialog
        open={uploadQueue.length > 0}
        mode="upload"
        originalName={uploadQueue[0]?.name ?? ""}
        position={{ index: uploadTotal - uploadQueue.length + 1, total: uploadTotal }}
        types={fileTypes.filter((t) => t.is_active)}
        saving={uploadSaving}
        onSave={handleUploadSave}
        onCancel={advanceUploadQueue}
      />
      {/* Edit file pop-up: rename and/or change the type */}
      <FileUploadDialog
        open={!!editingFile}
        mode="edit"
        originalName={editingFile?.file_name ?? ""}
        initialType={editingFile?.file_type ?? "other"}
        // a hidden type stays selectable for a file that already uses it
        types={fileTypes.filter((t) => t.is_active || t.key === editingFile?.file_type)}
        saving={editingFileSaving}
        onSave={handleEditFileSave}
        onCancel={() => setEditingFile(null)}
      />

      <Dialog open={!!previewFile} onOpenChange={(open) => !open && setPreviewFile(null)}>
        <DialogContent className="max-w-3xl p-0 overflow-hidden bg-black border-none [&>button]:hidden">
          <div className="relative">
            <button
              className="absolute top-3 right-3 z-10 bg-black/60 hover:bg-black/80 text-white rounded-full p-1.5"
              onClick={() => setPreviewFile(null)}
            >
              <X className="h-4 w-4" />
            </button>
            {previewFile && (
              <img
                src={previewFile.url}
                alt={previewFile.name}
                className="w-full max-h-[80vh] object-contain"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}