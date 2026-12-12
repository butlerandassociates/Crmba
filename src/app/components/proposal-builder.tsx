import { useState, useEffect, Fragment } from "react";
import { useRealtimeRefetch } from "../hooks/useRealtimeRefetch";
import { useParams, Link, useNavigate } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { Badge } from "./ui/badge";
import { Separator } from "./ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { ArrowLeft, Plus, Trash2, Save, Hammer, X, ChevronDown, ChevronUp, Loader2, AlertTriangle, MapPin, Pencil, FileText, Package, PenLine, BadgePercent, Wand2, Check, Percent, GripVertical } from "lucide-react";
import { Switch } from "./ui/switch";
import { clientsAPI, productsAPI, estimateTemplatesAPI, wizardVariantsAPI, estimatesAPI, activityLogAPI, companySettingsAPI } from "../utils/api";
import { calcBadQualifyingDirectCost, calcContingencyReserve } from "../utils/financials";
import { TemplateWizard } from "./wizards/template-wizard";
import { ConcreteWizard } from "./wizards/concrete-wizard"; // legacy fallback
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";

interface LineItem {
  id: string;
  category: string;
  productName: string;
  description?: string;
  quantity: number;
  fioQty?: number | null;
  unit: string;
  materialCost: number;
  laborCost: number;
  costPerUnit: number; // materialCost + laborCost
  markupPercent: number;
  pricePerUnit: number;
  totalPrice: number;
  salesTaxApplicable?: boolean;
  client_note?: string;
  showQty?: boolean; // show this line's quantity to the client (migration 134)
}


export function ProposalBuilder() {
  const { clientId } = useParams();
  const [client, setClient] = useState<any>(null);
  const [loadingClient, setLoadingClient] = useState(true);

  useEffect(() => {
    if (clientId) {
      clientsAPI.getById(clientId)
        .then((c) => {
          setClient(c);
          // Auto-lookup tax rate from zip code
          if (c?.zip) {
            supabase
              .from("zip_tax_rates")
              .select("total_rate, county")
              .eq("zip_code", c.zip.trim())
              .maybeSingle()
              .then(({ data }) => {
                if (data) {
                  setTaxRate(data.total_rate);
                  setTaxCounty(data.county);
                  setTaxSource("auto");
                } else {
                  setTaxSource("unknown");
                }
              });
          }
        })
        .catch(console.error)
        .finally(() => setLoadingClient(false));
    }
  }, [clientId]);

  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<any[]>([]);
  const [dbProducts, setDbProducts] = useState<any[]>([]);
  const [wizardVariants, setWizardVariants] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);

  const loadProducts = () => {
    productsAPI.getCategories().then(setCategories).catch(console.error);
    productsAPI.getAll().then(setDbProducts).catch(console.error);
    estimateTemplatesAPI.getAll().then(setTemplates).catch(console.error);
    wizardVariantsAPI.getAll().then(setWizardVariants).catch(console.error);
  };

  useEffect(() => { loadProducts(); }, []);
  useRealtimeRefetch(loadProducts, ["products_services", "service_categories", "estimate_templates"], "proposal-builder");

  // Every proposal created through this builder is a brand-new proposal, so it always
  // gets the new BAD/contingency model (Jonathan, Sep 7 2026: "make this for new
  // proposals going forward"). This is the one place `bad_rate` gets set at all —
  // existing proposals in the DB have it NULL forever and never pick up this model.
  const [defaultBadRate, setDefaultBadRate] = useState<number>(1.5);
  useEffect(() => {
    companySettingsAPI.get().then((s: any) => {
      if (s?.default_bad_rate != null) setDefaultBadRate(Number(s.default_bad_rate));
    }).catch(() => {});
  }, []);

  const [proposalTitle, setProposalTitle] = useState("");
  const [proposalDescription, setProposalDescription] = useState("");
  const [saveTouched, setSaveTouched] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedProduct, setSelectedProduct] = useState("");
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  // Client-facing notes per category (keyed by category name), shown on the proposal + PDF
  const [categoryNotes, setCategoryNotes] = useState<Record<string, string>>({});

  // Warn before leaving with unsaved line items
  useEffect(() => {
    const isDirty = lineItems.length > 0 || proposalTitle.trim() !== "" || customSections.length > 0;
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [lineItems, proposalTitle]);
  const [showWizard, setShowWizard] = useState(false);
  const [wizardType, setWizardType] = useState("");
  const [wizardTargetCategory, setWizardTargetCategory] = useState("");
  const [editingWizardCat, setEditingWizardCat] = useState("");
  const [activeTemplate, setActiveTemplate] = useState<any>(null);
  const [wizardInputs, setWizardInputs] = useState<Record<string, any>>({});
  const [wizardTypeMap, setWizardTypeMap] = useState<Record<string, string>>({});

  // Section rename
  const [renamingCat, setRenamingCat] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Delete section confirmation
  const [deletingCat, setDeletingCat] = useState<string | null>(null);

  // Section order for drag-free reordering
  const [sectionOrder, setSectionOrder] = useState<string[]>([]);
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [itemOrderTouched, setItemOrderTouched] = useState(false);

  // Custom blank sections (no items yet)
  const [customSections, setCustomSections] = useState<string[]>([]);
  const [showAddSectionDialog, setShowAddSectionDialog] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");

  // New same-type section wizard
  const [newSectionWizardTemplate, setNewSectionWizardTemplate] = useState<any>(null);
  const [showNewSectionWizardDialog, setShowNewSectionWizardDialog] = useState(false);
  const [newSectionWizardName, setNewSectionWizardName] = useState("");
  const [taxRate, setTaxRate] = useState<number>(0);
  const [taxSource, setTaxSource] = useState<"auto" | "unknown" | "manual">("manual");
  const [taxCounty, setTaxCounty] = useState<string>("");
  const [badOverride, setBadOverride] = useState<number | null>(null);
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [globalMarkupPct, setGlobalMarkupPct] = useState<number | null>(null);
  const [globalMarkupInput, setGlobalMarkupInput] = useState("");
  const [editingBad, setEditingBad] = useState(false);
  const [badInputValue, setBadInputValue] = useState("");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Savings & Fees
  const [discountType, setDiscountType] = useState<"percent" | "fixed">("percent");
  const [discountValue, setDiscountValue] = useState(0);
  const [discountLabel, setDiscountLabel] = useState("");
  const [stripeFeeEnabled, setStripeFeeEnabled] = useState(false);
  const [showSavingsDialog, setShowSavingsDialog] = useState(false);

  // Item picker modal (same as edit proposal)
  const [showItemPicker, setShowItemPicker] = useState(false);
  const [pickerCategory, setPickerCategory] = useState("");

  // Custom item form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customItem, setCustomItem] = useState({
    name: "", category: "", qty: 1, unit: "",
    materialCost: 0, laborCost: 0, markup: 0,
  });
  const customCostPerUnit = customItem.materialCost + customItem.laborCost;
  const customPricePerUnit = customCostPerUnit * (1 + customItem.markup / 100);
  const [customValidated, setCustomValidated] = useState(false);

  const resetCustomItem = () => {
    setCustomItem({ name: "", category: "", qty: 1, unit: "", materialCost: 0, laborCost: 0, markup: 0 });
    setCustomValidated(false);
  };

  const resetCustomForm = () => {
    resetCustomItem();
    setShowCustomForm(false);
  };

  const handleAddCustomItem = () => {
    setCustomValidated(true);
    if (!customItem.name.trim() || !customItem.category.trim() || !customItem.unit.trim()) return;
    addLineItem({
      category: customItem.category.trim(),
      productName: customItem.name.trim(),
      description: undefined,
      quantity: customItem.qty || 1,
      unit: customItem.unit.trim(),
      materialCost: customItem.materialCost,
      laborCost: customItem.laborCost,
      costPerUnit: customCostPerUnit,
      markupPercent: customItem.markup,
      pricePerUnit: customPricePerUnit,
      // Tax custom items that carry a material cost (labor-only customs have 0 material → no tax)
      salesTaxApplicable: customItem.materialCost > 0,
    });
    resetCustomForm();
    setShowItemPicker(false);
    setPickerCategory("");
  };

  // Qualifying categories for Base, Aggregate & Disposal
  const BAD_CATEGORIES = ["Concrete", "Pavers", "Retaining Walls", "Sod"];

  if (loadingClient) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!client) {
    return (
      <div className="p-4">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold">Client not found</h2>
          <Link to={`/clients?stage=${client?.status ?? ""}`}>
            <Button className="mt-4">Back to Clients</Button>
          </Link>
        </div>
      </div>
    );
  }

  // Drag-and-drop ordering of items within one section (pointer events: mouse + touch).
  const reorderItem = (fromId: string, toId: string) => {
    setLineItems((prev) => {
      const fromIdx = prev.findIndex((li) => li.id === fromId);
      const toIdx = prev.findIndex((li) => li.id === toId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
      if (prev[fromIdx].category !== prev[toIdx].category) return prev;
      setItemOrderTouched(true);
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const startItemDrag = (e: React.PointerEvent, itemId: string, cat: string) => {
    e.preventDefault();
    let target = itemId;
    setDragItemId(itemId);
    setDragOverId(itemId);
    const onMove = (ev: PointerEvent) => {
      if (ev.clientY < 90) window.scrollBy(0, -14);
      else if (ev.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("tr[data-item-id]") as HTMLElement | null;
      if (!row || row.dataset.itemCat !== cat) return;
      target = row.dataset.itemId as string;
      setDragOverId(target);
    };
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      setDragItemId(null);
      setDragOverId(null);
      if (target !== itemId) reorderItem(itemId, target);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const moveSection = (cat: string, dir: 'up' | 'down') => {
    setSectionOrder((prev) => {
      const idx = prev.indexOf(cat);
      if (dir === 'up' && idx <= 0) return prev;
      if (dir === 'down' && idx >= prev.length - 1) return prev;
      const next = [...prev];
      const swap = dir === 'up' ? idx - 1 : idx + 1;
      [next[idx], next[swap]] = [next[swap], next[idx]];
      return next;
    });
  };

  // A section belongs to a builder only if a builder really made it: saved builder answers under a mapped
  // type, or the section is named exactly after an active builder. A map entry alone (left by renaming a
  // hand-built section) does not count.
  const getBuilderType = (cat: string): string | null => {
    const mapped = wizardTypeMap[cat];
    if (mapped && wizardInputs[cat] && templates.some((t: any) => t.category === mapped)) return mapped;
    if (templates.some((t: any) => t.category === cat)) return cat;
    return null;
  };

  const handleCategorySelect = (category: string) => {
    setSelectedCategory(category);
    setSelectedProduct("");
    const template = templates.find((t: any) => t.category === category);
    if (template) {
      setActiveTemplate(template);
      setWizardType(category);
      setWizardTargetCategory(category);
      setEditingWizardCat("");
      setShowWizard(true);
    }
  };

  const handleEditSectionWizard = (cat: string) => {
    const wType = getBuilderType(cat);
    if (!wType) return;
    const template = templates.find((t: any) => t.category === wType);
    setActiveTemplate(template ?? null);
    setWizardType(wType);
    setWizardTargetCategory(cat);
    setEditingWizardCat(cat);
    setShowWizard(true);
  };

  const handleStartNewSectionWizard = () => {
    const name = newSectionWizardName.trim();
    if (!name || !newSectionWizardTemplate) return;
    if (lineItems.some((li) => li.category === name)) {
      toast.error(`A section named "${name}" already exists — choose a different name.`);
      return;
    }
    setWizardTypeMap((prev) => ({ ...prev, [name]: newSectionWizardTemplate.category }));
    setActiveTemplate(newSectionWizardTemplate);
    setWizardType(newSectionWizardTemplate.category);
    setWizardTargetCategory(name);
    setEditingWizardCat("");
    setShowNewSectionWizardDialog(false);
    setShowWizard(true);
  };

  const handleRenameCategory = (oldCat: string, newCat: string) => {
    const trimmed = newCat.trim();
    if (!trimmed || trimmed === oldCat) { setRenamingCat(null); return; }
    setLineItems((prev) => prev.map((li) => li.category === oldCat ? { ...li, category: trimmed } : li));
    setSectionOrder((prev) => prev.map((c) => c === oldCat ? trimmed : c));
    setCustomSections((prev) => prev.map((c) => c === oldCat ? trimmed : c));
    const builderType = getBuilderType(oldCat);
    setWizardTypeMap((prev) => {
      const updated = { ...prev };
      delete updated[oldCat];
      if (builderType && builderType !== trimmed) updated[trimmed] = builderType;
      return updated;
    });
    setWizardInputs((prev) => {
      const updated = { ...prev };
      const oldData = updated[oldCat];
      if (oldData) { updated[trimmed] = oldData; delete updated[oldCat]; }
      return updated;
    });
    setRenamingCat(null);
  };

  const handleDeleteCategory = (cat: string) => {
    setLineItems((prev) => prev.filter((li) => li.category !== cat));
    setSectionOrder((prev) => prev.filter((c) => c !== cat));
    setCustomSections((prev) => prev.filter((c) => c !== cat));
    setWizardTypeMap((prev) => { const u = { ...prev }; delete u[cat]; return u; });
    setWizardInputs((prev) => { const u = { ...prev }; delete u[cat]; return u; });
    setDeletingCat(null);
    toast.success(`"${cat}" section removed.`);
  };

  const handleProductSelect = (productId: string) => {
    setSelectedProduct(productId);
    const product = dbProducts.find((p: any) => p.id === productId);

    if (product) {
      const materialCost = product.material_cost ?? 0;
      const laborCost = product.labor_cost ?? 0;
      const markup = product.markup_percentage ?? 0;
      const costPerUnit = Math.round((materialCost + laborCost) * 100) / 100;
      const pricePerUnit = Math.round(costPerUnit * (1 + markup / 100) * 100) / 100;

      addLineItem({
        category: selectedCategory,
        productName: product.name,
        description: product.description,
        quantity: 1,
        unit: product.unit,
        costPerUnit,
        markupPercent: markup,
        pricePerUnit,
        materialCost,
        laborCost,
        salesTaxApplicable: product.sales_tax_rate != null,
      });

      setSelectedCategory("");
      setSelectedProduct("");
          }
  };

  const addLineItem = (item: Omit<LineItem, "id" | "totalPrice">) => {
    const newItem: LineItem = {
      ...item,
      id: `item-${Date.now()}-${Math.random()}`,
      fioQty: item.fioQty ?? ((item.laborCost ?? 0) > 0 ? item.quantity : 0),
      totalPrice: item.quantity * item.pricePerUnit,
    };
    setLineItems([...lineItems, newItem]);
    setSectionOrder((prev) => prev.includes(item.category) ? prev : [...prev, item.category]);
  };

  const addLineItemsFromWizard = (items: Omit<LineItem, "id" | "totalPrice">[], formData?: Record<string, any>) => {
    const targetCat = wizardTargetCategory || wizardType;
    const newItems = items.map((item) => ({
      ...item,
      id: `item-${Date.now()}-${Math.random()}`,
      category: targetCat,
      fioQty: item.fioQty ?? ((item.laborCost ?? 0) > 0 ? item.quantity : 0),
      totalPrice: item.quantity * item.pricePerUnit,
    }));
    setLineItems((prev) => {
      // Re-running a wizard replaces its lines; keep each line's "Show QTY" choice (matched by product name)
      const keptFlags = new Map(prev.filter((li) => li.category === editingWizardCat).map((li) => [li.productName, !!li.showQty]));
      const withFlags = newItems.map((n) => ({ ...n, showQty: n.showQty ?? keptFlags.get(n.productName) ?? false }));
      return editingWizardCat
        ? [...prev.filter((li) => li.category !== editingWizardCat), ...withFlags]
        : [...prev, ...withFlags];
    });
    if (formData) setWizardInputs((prev) => ({ ...prev, [targetCat]: formData }));
    if (targetCat !== wizardType) setWizardTypeMap((prev) => ({ ...prev, [targetCat]: wizardType }));
    setSectionOrder((prev) => prev.includes(targetCat) ? prev : [...prev, targetCat]);
    setCustomSections((prev) => prev.filter((c) => c !== targetCat));
    setShowWizard(false);
    setSelectedCategory("");
    setEditingWizardCat("");
    setWizardTargetCategory("");
  };

  const updateLineItem = (id: string, field: keyof LineItem, value: any) => {
    setLineItems(
      lineItems.map((item) => {
        if (item.id === id) {
          const updated = { ...item, [field]: value };
          if (field === "quantity") updated.fioQty = value;
          updated.totalPrice = updated.quantity * updated.pricePerUnit;
          return updated;
        }
        return item;
      })
    );
  };

  const removeLineItem = (id: string) => {
    setLineItems(lineItems.filter((item) => item.id !== id));
  };

  const titleErr = !proposalTitle.trim() ? "Proposal title is required." : "";
  const itemsErr = lineItems.length === 0 ? "Please add at least one line item." : "";
  const totalErr = lineItems.length > 0 && lineItems.reduce((sum, item) => sum + item.totalPrice, 0) <= 0 ? "Proposal total must be greater than $0." : "";

  const handleSaveProposal = async () => {
    setSaveTouched(true);
    if (titleErr || itemsErr || totalErr) return;
    setSaving(true);
    try {
      const subtotalVal = lineItems.reduce((sum, item) => sum + item.totalPrice, 0);
      const totalCostVal = lineItems.reduce((sum, item) => sum + item.quantity * item.costPerUnit, 0);
      // BAD no longer counts toward revenue/GP for new proposals — Jonathan, Sep 6-7 2026.
      // It's still part of what the client pays (see preStripeVal below), just tracked
      // separately as contingency_reserve instead of inflating profit.
      const grossProfitVal = subtotalVal - totalCostVal;
      const profitMarginVal = subtotalVal > 0 ? (grossProfitVal / subtotalVal) * 100 : 0;

      const taxableVal = lineItems
        .filter((item) => item.salesTaxApplicable)
        .reduce((sum, item) => sum + (item.quantity * item.materialCost), 0);
      const taxAmountVal = taxEnabled ? taxableVal * (taxRate / 100) : 0;

      // Use badPrice from component scope — respects manual override if set
      const discountAmtVal = discountType === "percent"
        ? Math.round(subtotalVal * discountValue / 100 * 100) / 100
        : Math.min(discountValue, subtotalVal);
      const preStripeVal = subtotalVal + (hasBad ? badPrice : 0) + taxAmountVal - discountAmtVal;
      const stripeFeeVal = stripeFeeEnabled ? Math.round((preStripeVal * 0.029 + 0.30) * 100) / 100 : 0;
      const totalVal = preStripeVal + stripeFeeVal;

      const estimate = {
        client_id: clientId,
        title: proposalTitle.trim(),
        description: proposalDescription.trim() || null,
        status: "draft",
        subtotal: subtotalVal,
        tax_amount: taxAmountVal,
        tax_label: taxEnabled && taxRate > 0 ? `Sales Tax (${taxRate}% on materials)${taxCounty ? ` — ${taxCounty}` : ""}` : null,
        total: totalVal,
        total_cost: totalCostVal,
        gross_profit: grossProfitVal,
        profit_margin: profitMarginVal,
        bad_amount: hasBad && badPrice > 0 ? badPrice : null,
        // Marks this as a "new model" proposal forever — see migration 121 and
        // financials.ts. Only set here, at creation; never backfilled onto old rows.
        bad_rate: defaultBadRate,
        contingency_reserve: hasBad ? badPrice : 0,
        contingency_consumed: 0,
        discount_type: discountType,
        discount_percentage: discountType === "percent" ? discountValue : 0,
        discount_amount: discountAmtVal,
        discount_label: discountLabel || null,
        stripe_fee_enabled: stripeFeeEnabled,
        stripe_fee_amount: stripeFeeVal,
        category_notes: categoryNotes,
        wizard_inputs: (() => { const all = { ...wizardInputs, ...(Object.keys(wizardTypeMap).length > 0 ? { _wizardTypeMap: wizardTypeMap } : {}), ...(customSections.length > 0 ? { _customSections: customSections } : {}), ...(globalMarkupPct !== null ? { _markupPct: globalMarkupPct } : {}), ...(itemOrderTouched ? { _manualItemOrder: true } : {}) }; return Object.keys(all).length > 0 ? all : undefined; })(),
      };

      // sort_order follows what's on screen: sections in their shown order, items in their dragged order
      const orderedCats = [...new Set([...sectionOrder, ...lineItems.map((li) => li.category)])];
      const sortOrderById = new Map<string, number>();
      let sortIdx = 0;
      for (const c of orderedCats) {
        for (const li of lineItems) if (li.category === c) sortOrderById.set(li.id, sortIdx++);
      }
      const items = lineItems.map((item) => ({
        sort_order: sortOrderById.get(item.id) ?? 999,
        category: item.category,
        name: item.productName,
        product_name: item.productName,
        description: item.description || null,
        client_note: item.client_note?.trim() || null,
        // always explicit: a bulk insert where only some rows carry show_qty would send NULL for the rest
        show_qty: !!item.showQty,
        quantity: item.quantity,
        fio_qty: item.fioQty ?? null,
        unit: item.unit,
        material_cost: item.materialCost,
        labor_cost: item.laborCost,
        cost_per_unit: item.costPerUnit,
        markup_percent: item.markupPercent,
        price_per_unit: item.pricePerUnit,
        client_price: item.pricePerUnit,
        total_price: item.totalPrice,
      }));

      const saved = await estimatesAPI.create(estimate, items, []);
      activityLogAPI.create({ client_id: clientId, action_type: "proposal_created", description: `Proposal created: "${proposalTitle.trim()}" — total: $${totalVal.toLocaleString()}` }).catch(() => {});
      toast.success("Proposal saved!");
      navigate(`/proposals/${saved.id}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to save proposal");
    } finally {
      setSaving(false);
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(value);
  };

  // Get products for selected category from DB
  const isComplexCategory = (cat: string) => templates.some((t: any) => t.category === cat);
  const categoryProducts = dbProducts.filter(
    (p: any) => p.category?.name === selectedCategory && !isComplexCategory(selectedCategory)
  );

  // Group line items by category
  const groupedLineItems = lineItems.reduce((acc, item) => {
    if (!acc[item.category]) {
      acc[item.category] = [];
    }
    acc[item.category].push(item);
    return acc;
  }, {} as Record<string, LineItem[]>);

  // Calculate totals — tax on materials only, for products flagged as tax-applicable
  const subtotal = lineItems.reduce((sum, item) => sum + item.totalPrice, 0);
  const taxableMaterials = lineItems
    .filter((item) => item.salesTaxApplicable)
    .reduce((sum, item) => sum + (item.quantity * item.materialCost), 0);
  const tax = taxEnabled ? taxableMaterials * (taxRate / 100) : 0;

  // Base, Aggregate & Disposal — new proposals only (this builder always creates new
  // ones): rate x qualifying DIRECT COST, not price. Same figure serves as both the
  // client-facing bad_amount and the internal contingency_reserve — see financials.ts.
  const badQualifyingDirectCost = calcBadQualifyingDirectCost(
    lineItems.map((item) => ({ category: item.category, quantity: item.quantity, material_cost: item.materialCost, labor_cost: item.laborCost }))
  );
  const badPriceAuto = calcContingencyReserve(badQualifyingDirectCost, defaultBadRate);
  const badPrice = badOverride !== null ? badOverride : badPriceAuto;
  const hasBad = badPriceAuto > 0;

  const discountAmt = discountType === "percent"
    ? Math.round(subtotal * discountValue / 100 * 100) / 100
    : Math.min(discountValue, subtotal);
  const preStripeTotal = subtotal + (hasBad ? badPrice : 0) + tax - discountAmt;
  const stripeFeeAmt = stripeFeeEnabled ? Math.round((preStripeTotal * 0.029 + 0.30) * 100) / 100 : 0;
  const total = preStripeTotal + stripeFeeAmt;

  // Calculate cost (what it costs you)
  const totalCost = lineItems.reduce((sum, item) => sum + (item.quantity * item.costPerUnit), 0);
  const grossProfit = subtotal - totalCost;
  const profitMargin = subtotal > 0 ? (grossProfit / subtotal) * 100 : 0;

  return (
    <div className="flex flex-col">
      {/* Header — sticky so it stays visible while scrolling */}
      <div className="sticky top-0 z-20 border-b p-3 sm:p-4 bg-white shadow-sm">
        {/* phones: title row, then the two action buttons share the next row (Jonathan, Oct 20 2026: builder is hard to use on mobile) */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-0">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => {
                const isDirty = lineItems.length > 0 || proposalTitle.trim() !== "" || customSections.length > 0;
                if (isDirty) setShowUnsavedDialog(true);
                else navigate(`/clients/${clientId}`);
              }}
            >
              <ArrowLeft className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Back</span>
            </Button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold leading-tight">New Proposal</h1>
              <p className="text-sm text-muted-foreground truncate">{`${client?.first_name ?? ""} ${client?.last_name ?? ""}`.trim()}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => setShowSavingsDialog(true)}>
              <BadgePercent className="h-4 w-4 mr-2" />
              Savings & Fees
            </Button>
            <Button className="flex-1 sm:flex-none" onClick={handleSaveProposal} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              {saving ? "Saving..." : "Save Proposal"}
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content - no inner scroll, parent main handles it */}
      <div className="p-3 sm:p-6">

        {/* Top Row: Proposal Details + Add Items + Metrics (stacked on phones, 3 across from md up) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5 mb-6">
          {/* Proposal Details */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Proposal Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Title <span className="text-destructive">*</span></Label>
                <Input
                  placeholder="e.g., Backyard Patio & Outdoor Kitchen"
                  value={proposalTitle}
                  onChange={(e) => { setProposalTitle(e.target.value); }}
                  className={saveTouched && titleErr ? "border-red-500" : ""}
                />
                {saveTouched && titleErr && <p className="text-xs text-red-500">{titleErr}</p>}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Description</Label>
                <Textarea
                  placeholder="Brief description of the project..."
                  rows={3}
                  value={proposalDescription}
                  onChange={(e) => setProposalDescription(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          {/* Add Items Section */}
          <Card className="border-primary/20">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Plus className="h-4 w-4 text-primary" />
                Add Items to Proposal
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">1. Select Category</Label>
                  <Select value={selectedCategory} onValueChange={handleCategorySelect}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a product category..." />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((cat: any) => {
                        const hasTemplate = templates.some((t: any) => t.category === cat.name);
                        return (
                          <SelectItem key={cat.id} value={cat.name}>
                            {cat.name}
                            {hasTemplate && <Badge variant="secondary" className="ml-2 text-xs">Builder</Badge>}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                {selectedCategory && !isComplexCategory(selectedCategory) && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">2. Select Item</Label>
                    <Select value={selectedProduct} onValueChange={handleProductSelect}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choose an item to add..." />
                      </SelectTrigger>
                      <SelectContent>
                        {categoryProducts.length > 0 ? (
                          categoryProducts.map((product) => (
                            <SelectItem key={product.id} value={product.id}>
                              {product.name}
                            </SelectItem>
                          ))
                        ) : (
                          <SelectItem value="none" disabled>No products available - Add in Admin Portal</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {selectedCategory && isComplexCategory(selectedCategory) && (
                  <div className="text-sm text-muted-foreground p-3 bg-muted/50 rounded-lg">
                    <Hammer className="h-4 w-4 inline mr-2" />
                    The {wizardType} builder will guide you through the estimate
                  </div>
                )}

                {/* Divider + Custom Item toggle */}
                <div className="pt-1">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                    <div className="flex-1 border-t" />
                    <span>or</span>
                    <div className="flex-1 border-t" />
                  </div>
                  {!showCustomForm ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full text-xs gap-1.5"
                      onClick={() => setShowCustomForm(true)}
                    >
                      <PenLine className="h-3.5 w-3.5" />
                      Custom Item
                    </Button>
                  ) : (
                    <div className="border rounded-lg p-3 space-y-2 bg-amber-50/40 border-amber-200">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-semibold text-amber-800">Custom Item</span>
                        <button type="button" onClick={resetCustomForm} className="text-muted-foreground hover:text-foreground">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Name + Category */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Name *</Label>
                          <Input
                            placeholder="e.g. Custom Lighting"
                            value={customItem.name}
                            onChange={(e) => setCustomItem((p) => ({ ...p, name: e.target.value }))}
                            className={`h-10 md:h-8 text-base md:text-xs ${customValidated && !customItem.name.trim() ? "border-red-400" : ""}`}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Category *</Label>
                          <Input
                            placeholder="e.g. Landscaping"
                            value={customItem.category}
                            onChange={(e) => setCustomItem((p) => ({ ...p, category: e.target.value }))}
                            className={`h-10 md:h-8 text-base md:text-xs ${customValidated && !customItem.category.trim() ? "border-red-400" : ""}`}
                          />
                        </div>
                      </div>

                      {/* Qty + Unit */}
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Qty</Label>
                          <Input
                            type="number" min={0}
                            value={customItem.qty}
                            onChange={(e) => setCustomItem((p) => ({ ...p, qty: parseFloat(e.target.value) || 0 }))}
                            className="h-10 md:h-8 text-base md:text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Unit *</Label>
                          <Input
                            placeholder="e.g. SF, LF, EA"
                            value={customItem.unit}
                            onChange={(e) => setCustomItem((p) => ({ ...p, unit: e.target.value }))}
                            className={`h-10 md:h-8 text-base md:text-xs ${customValidated && !customItem.unit.trim() ? "border-red-400" : ""}`}
                          />
                        </div>
                      </div>

                      {/* Costs */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Material $</Label>
                          <Input
                            type="number" min={0} step={0.01}
                            value={customItem.materialCost}
                            onChange={(e) => setCustomItem((p) => ({ ...p, materialCost: parseFloat(e.target.value) || 0 }))}
                            className="h-10 md:h-8 text-base md:text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Labor $</Label>
                          <Input
                            type="number" min={0} step={0.01}
                            value={customItem.laborCost}
                            onChange={(e) => setCustomItem((p) => ({ ...p, laborCost: parseFloat(e.target.value) || 0 }))}
                            className="h-10 md:h-8 text-base md:text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Markup %</Label>
                          <Input
                            type="number" min={0} step={1}
                            value={customItem.markup}
                            onChange={(e) => setCustomItem((p) => ({ ...p, markup: parseFloat(e.target.value) || 0 }))}
                            className="h-10 md:h-8 text-base md:text-xs"
                          />
                        </div>
                      </div>

                      {/* Live price preview */}
                      {customCostPerUnit > 0 && (
                        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-amber-200">
                          <span>Price / unit</span>
                          <span className="font-semibold text-foreground">{formatCurrency(customPricePerUnit)}</span>
                        </div>
                      )}

                      <Button
                        type="button"
                        size="sm"
                        className="w-full h-8 text-xs mt-1"
                        onClick={handleAddCustomItem}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add to Proposal
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Internal Metrics */}
          <Card className="bg-muted/50 md:col-span-2 lg:col-span-1">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm text-muted-foreground">Internal Metrics (Admin Only)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-3 md:gap-4 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">Total Cost</div>
                  <div className="font-semibold">{formatCurrency(totalCost)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Gross Profit</div>
                  <div className="font-semibold text-green-600">{formatCurrency(grossProfit)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Margin</div>
                  <div className="font-semibold">{profitMargin.toFixed(1)}%</div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Full-Width Line Items Table */}
        <Card className={saveTouched && (itemsErr || totalErr) ? "border-red-500" : ""}>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Proposal Line Items</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
              {lineItems.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="gap-1.5">
                      <Wand2 className="h-4 w-4" />Add via Builder
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel><span className="text-xs">Select builder</span></DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {templates.map((t: any) => {
                      const existingCat = [...new Set(lineItems.map((li) => li.category))].find((c) => getBuilderType(c) === t.category) ?? null;
                      const targetCat = existingCat ?? t.category;
                      return (
                        <Fragment key={t.id ?? t.category}>
                          <DropdownMenuItem onClick={() => {
                            setActiveTemplate(t); setWizardType(t.category);
                            setWizardTargetCategory(targetCat);
                            setEditingWizardCat(existingCat ? targetCat : "");
                            setShowWizard(true);
                          }}>
                            {existingCat ? `Edit "${targetCat}" in Builder` : t.category}
                          </DropdownMenuItem>
                          {existingCat && (
                            <DropdownMenuItem onClick={() => { setNewSectionWizardTemplate(t); setNewSectionWizardName(""); setShowNewSectionWizardDialog(true); }}>
                              + New {t.category} section…
                            </DropdownMenuItem>
                          )}
                        </Fragment>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button variant="outline" size="sm" onClick={() => { setNewSectionName(""); setShowAddSectionDialog(true); }}>
                <Plus className="h-4 w-4 mr-1.5" />Add Section
              </Button>
              </div>
            </div>
          </CardHeader>
          {saveTouched && (itemsErr || totalErr) && (
            <div className="px-4 md:px-6 pb-2">
              <p className="text-xs text-red-500">{itemsErr || totalErr}</p>
            </div>
          )}
          <CardContent className="p-0">
            {lineItems.length === 0 && customSections.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-muted-foreground">
                <FileText className="h-10 w-10 mb-3 opacity-20" />
                <p className="text-sm font-medium">No items added yet</p>
                <p className="text-xs mt-1">Select a category above to add products to this proposal.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="block md:table w-full md:min-w-[640px] text-sm">
                  <thead className="hidden md:table-header-group">
                    <tr className="border-b bg-muted/40">
                      <th className="text-left px-6 py-3 font-semibold text-muted-foreground">Product</th>
                      <th className="text-center px-4 py-3 font-semibold text-muted-foreground w-[110px]">FIO Qty</th>
                      <th className="text-center px-4 py-3 font-semibold text-muted-foreground w-[130px]">Qty</th>
                      <th className="text-left px-4 py-3 font-semibold text-muted-foreground w-[110px]">Unit</th>
                      <th className="text-right px-4 py-3 font-semibold text-muted-foreground w-[140px]">Rate ($)</th>
                      <th className="text-right px-6 py-3 font-semibold text-muted-foreground w-[130px]">Total</th>
                      <th className="px-2 py-3 w-[40px]"></th>
                      <th className="px-2 py-3 w-[40px]"></th>
                    </tr>
                  </thead>
                  <tbody className="block md:table-row-group">
                    {(() => {
                      const allKnown = [...new Set([...sectionOrder, ...Object.keys(groupedLineItems), ...customSections])];
                      const allCats = allKnown.filter((c) => groupedLineItems[c] || customSections.includes(c));
                      return allCats.map((category) => {
                      const items = groupedLineItems[category] ?? [];
                      const catIdx = allCats.indexOf(category);
                      const totalCats = allCats.length;
                      const hasWizard = getBuilderType(category) !== null;
                      return (
                      <Fragment key={category}>
                        {/* Category section header */}
                        <tr className="block md:table-row bg-slate-100/80 border-y border-slate-200">
                          <td colSpan={8} className="block md:table-cell px-4 md:px-6 py-2">
                            <div className="flex flex-col gap-1.5 md:flex-row md:items-center md:justify-between">
                              {renamingCat === category ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    className="text-xs font-semibold uppercase tracking-wide border border-input rounded px-2 py-0.5 bg-background w-48 focus:outline-none focus:ring-1 focus:ring-ring"
                                    value={renameValue}
                                    onChange={(e) => setRenameValue(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Enter") handleRenameCategory(category, renameValue); if (e.key === "Escape") setRenamingCat(null); }}
                                    autoFocus
                                  />
                                  <button onClick={() => handleRenameCategory(category, renameValue)} className="text-green-600 hover:text-green-700"><Check className="h-3.5 w-3.5" /></button>
                                  <button onClick={() => setRenamingCat(null)} className="text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 group">
                                  <span className="text-xs font-semibold uppercase text-muted-foreground tracking-wide">{category}</span>
                                  <button onClick={() => { setRenamingCat(category); setRenameValue(category); }} className="md:opacity-0 md:group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground p-1 -m-1">
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-1">
                                {items.length > 0 && (
                                  <label className="flex items-center gap-1.5 mr-2 text-xs text-muted-foreground cursor-pointer select-none" title="Show the quantity of every line in this section to the client">
                                    <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={items.every((li) => li.showQty)}
                                      onChange={(e) => setLineItems((prev) => prev.map((li) => li.category === category ? { ...li, showQty: e.target.checked } : li))} />
                                    Show QTY
                                  </label>
                                )}
                                <div className="flex items-center mr-1">
                                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground" disabled={catIdx === 0} onClick={() => moveSection(category, 'up')}><ChevronUp className="h-3.5 w-3.5" /></Button>
                                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground" disabled={catIdx === totalCats - 1} onClick={() => moveSection(category, 'down')}><ChevronDown className="h-3.5 w-3.5" /></Button>
                                </div>
                                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={() => {
                                  const isDbCat = categories.some((c: any) => c.name === category);
                                  if (isDbCat) { setPickerCategory(category); } else { resetCustomItem(); setCustomItem((p) => ({ ...p, category })); setPickerCategory("__custom__"); }
                                  setShowItemPicker(true);
                                }}>
                                  <Plus className="h-3.5 w-3.5" />Add Item
                                </Button>
                                {hasWizard && (
                                  <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={() => handleEditSectionWizard(category)}>
                                    <Wand2 className="h-3.5 w-3.5" />Edit in Builder
                                  </Button>
                                )}
                                <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5 text-muted-foreground hover:text-destructive" onClick={() => setDeletingCat(category)}>
                                  <Trash2 className="h-3.5 w-3.5" />Delete
                                </Button>
                              </div>
                            </div>
                          </td>
                        </tr>
                        {/* Category client note — shown under the section header on the proposal + PDF */}
                        <tr className="block md:table-row border-b border-slate-100">
                          <td colSpan={8} className="block md:table-cell px-4 md:px-6 pb-2 pt-1 md:pt-0 bg-slate-100/40">
                            <Input
                              placeholder={`Client note for "${category}" (optional) — shows on the proposal`}
                              value={categoryNotes[category] ?? ""}
                              onChange={(e) => setCategoryNotes((prev) => ({ ...prev, [category]: e.target.value }))}
                              className="h-9 md:h-7 text-base md:text-xs"
                            />
                          </td>
                        </tr>
                        {items.length === 0 && (
                          <tr className="block md:table-row border-b border-slate-100">
                            <td colSpan={8} className="block md:table-cell px-4 md:px-6 py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-xs text-muted-foreground italic">No items yet —</p>
                                <Button variant="outline" size="sm" className="h-6 text-xs px-2 gap-1" onClick={() => {
                                  const isDbCat = categories.some((c: any) => c.name === category);
                                  if (isDbCat) { setPickerCategory(category); } else { resetCustomItem(); setCustomItem((p) => ({ ...p, category })); setPickerCategory("__custom__"); }
                                  setShowItemPicker(true);
                                }}>
                                  <Plus className="h-3 w-3" />Add Item
                                </Button>
                                {hasWizard && (
                                  <Button variant="outline" size="sm" className="h-6 text-xs px-2 gap-1" onClick={() => handleEditSectionWizard(category)}>
                                    <Wand2 className="h-3 w-3" />Add via Builder
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                        {items.map((item) => {
                          const isExpanded = expandedRows.has(item.id);
                          return (
                            <Fragment key={item.id}>
                              <tr
                                key={item.id}
                                data-item-id={item.id}
                                data-item-cat={category}
                                className={`grid grid-cols-2 gap-x-3 gap-y-3 px-4 py-4 md:table-row md:p-0 border-b border-slate-100 hover:bg-primary/5 transition-colors group ${dragItemId === item.id ? "opacity-40" : ""} ${dragItemId !== null && dragOverId === item.id && dragItemId !== item.id ? "bg-primary/10 shadow-[inset_0_2px_0_0_hsl(var(--primary))]" : ""}`}
                              >
                                <td className="col-span-2 md:table-cell md:px-6 md:py-4">
                                  <div className="flex items-start gap-2">
                                    {items.length > 1 && (
                                      <span
                                        onPointerDown={(e) => startItemDrag(e, item.id, category)}
                                        title="Drag to reorder within this section"
                                        className="mt-0.5 shrink-0 cursor-grab touch-none select-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
                                      >
                                        <GripVertical className="h-4 w-4" />
                                      </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-sm">{item.productName}</div>
                                  {item.description && (
                                    <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{item.description}</div>
                                  )}
                                  {/* Client note — shown to the client on the proposal + PDF */}
                                  <Input
                                    placeholder="Client note (optional)…"
                                    value={item.client_note ?? ""}
                                    onChange={(e) => updateLineItem(item.id, "client_note" as any, e.target.value)}
                                    className="h-9 md:h-7 text-base md:text-xs mt-1.5 max-w-md"
                                  />
                                  <label className="flex items-center gap-1.5 mt-1.5 text-xs text-muted-foreground cursor-pointer w-fit select-none">
                                    <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={!!item.showQty}
                                      onChange={(e) => updateLineItem(item.id, "showQty" as any, e.target.checked as any)} />
                                    Show QTY to client{item.showQty && item.quantity > 0 ? ` (${item.quantity}${item.unit ? " " + item.unit : ""})` : ""}
                                  </label>
                                    </div>
                                  </div>
                                </td>
                                {/* on phones each cell shows its own label, since the column headers are hidden */}
                                <td className="md:table-cell md:px-4 md:py-4 md:text-center">
                                  <span className="md:hidden block text-[11px] uppercase tracking-wide text-muted-foreground mb-1">FIO Qty</span>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    value={item.fioQty ?? 0}
                                    onChange={(e) => updateLineItem(item.id, "fioQty" as any, parseFloat(e.target.value) || null)}
                                    className="h-11 md:h-9 text-base md:text-sm md:text-center md:w-28 md:mx-auto"
                                  />
                                </td>
                                <td className="md:table-cell md:px-4 md:py-4 md:text-center">
                                  <span className="md:hidden block text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Qty{item.unit ? ` (${item.unit})` : ""}</span>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    value={item.quantity}
                                    onChange={(e) => updateLineItem(item.id, "quantity", parseFloat(e.target.value) || 0)}
                                    className="h-11 md:h-9 text-base md:text-sm md:text-center md:w-28 md:mx-auto"
                                  />
                                </td>
                                <td className="hidden md:table-cell md:px-4 md:py-4 text-muted-foreground text-sm font-medium">{item.unit}</td>
                                <td className="md:table-cell md:px-4 md:py-4">
                                  <span className="md:hidden block text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Rate ($)</span>
                                  <Input
                                    type="number"
                                    inputMode="decimal"
                                    value={parseFloat(item.pricePerUnit.toFixed(2))}
                                    onChange={(e) => updateLineItem(item.id, "pricePerUnit", parseFloat(e.target.value) || 0)}
                                    className="h-11 md:h-9 text-base md:text-sm md:text-right md:w-32 md:ml-auto"
                                  />
                                </td>
                                <td className="md:table-cell md:px-6 md:py-4 md:text-right font-bold text-sm flex flex-col justify-end items-end md:block">
                                  <span className="md:hidden block text-[11px] font-normal uppercase tracking-wide text-muted-foreground mb-1">Total</span>
                                  <span className="text-base md:text-sm leading-[44px] md:leading-normal">{formatCurrency(item.totalPrice)}</span>
                                </td>
                                <td className="md:table-cell md:px-2 md:py-4 md:text-center">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-10 w-auto px-3 gap-1 md:h-8 md:w-8 md:p-0 text-muted-foreground"
                                    onClick={() => setExpandedRows((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                                      return next;
                                    })}
                                  >
                                    {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                    <span className="md:hidden text-xs">Details</span>
                                  </Button>
                                </td>
                                <td className="flex justify-end md:table-cell md:px-2 md:py-4 md:text-center">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setPendingDeleteId(item.id)}
                                    className="h-10 w-auto px-3 gap-1 md:h-8 md:w-8 md:p-0 text-muted-foreground hover:text-destructive md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                                  >
                                    <X className="h-4 w-4" /><span className="md:hidden text-xs">Remove</span>
                                  </Button>
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr key={`${item.id}-exp`} className="block md:table-row bg-muted/30 border-b border-slate-100">
                                  <td colSpan={8} className="block md:table-cell px-4 py-3 md:pr-[100px] md:pl-6">
                                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 md:justify-end md:gap-8 text-xs">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-muted-foreground font-medium uppercase tracking-wide">Crew Cost/Unit</span>
                                        <span className="font-semibold">{formatCurrency(item.laborCost)}</span>
                                      </div>
                                      <div className="hidden md:block h-3 w-px bg-border" />
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-muted-foreground font-medium uppercase tracking-wide">Material/Unit</span>
                                        <span className="font-semibold">{formatCurrency(item.materialCost)}</span>
                                      </div>
                                      <div className="hidden md:block h-3 w-px bg-border" />
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-muted-foreground font-medium uppercase tracking-wide">Cost/Unit</span>
                                        <span className="font-semibold">{formatCurrency(item.costPerUnit)}</span>
                                      </div>
                                      <div className="hidden md:block h-3 w-px bg-border" />
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-muted-foreground font-medium uppercase tracking-wide">Markup</span>
                                        <span className="font-semibold text-amber-600">{parseFloat(item.markupPercent.toFixed(2))}%</span>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                      );
                    });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Totals */}
        {lineItems.length > 0 && (
          <div className="mt-4 flex justify-end">
            <div className="w-full md:w-[520px] bg-white border rounded-lg p-4 md:p-5">
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-semibold">{formatCurrency(subtotal)}</span>
                </div>

                {/* Global Markup Override */}
                <div className="flex flex-wrap items-center justify-between gap-y-1 text-sm">
                  <div className="flex items-center gap-1.5">
                    <Percent className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="text-muted-foreground">Global Markup %</span>
                    {globalMarkupPct !== null && (
                      <Badge variant="outline" className="text-xs px-1.5 py-0 text-amber-600 border-amber-400">override</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={0}
                      step={1}
                      placeholder="e.g. 50"
                      value={globalMarkupInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setGlobalMarkupInput(raw);
                        const val = parseFloat(raw);
                        if (!isNaN(val) && val >= 0) {
                          setGlobalMarkupPct(val);
                          setLineItems(prev => prev.map(item => {
                            const pricePerUnit = Math.round(item.costPerUnit * (1 + val / 100) * 100) / 100;
                            return { ...item, markupPercent: val, pricePerUnit, totalPrice: Math.round(pricePerUnit * item.quantity * 100) / 100 };
                          }));
                        } else if (raw === "") {
                          setGlobalMarkupPct(null);
                        }
                      }}
                      className="h-9 md:h-7 w-24 text-base md:text-sm text-right"
                    />
                    <span className="text-xs text-muted-foreground">%</span>
                    {globalMarkupPct !== null && (
                      <button
                        type="button"
                        className="text-xs text-muted-foreground hover:text-destructive"
                        title="Clear override"
                        onClick={() => { setGlobalMarkupPct(null); setGlobalMarkupInput(""); }}
                      >✕</button>
                    )}
                  </div>
                </div>

                {/* Base, Aggregate & Disposal */}
                {hasBad && (
                  <div className="flex justify-between text-sm items-center">
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">Base, Aggregate & Disposal</span>
                      {badOverride === null
                        ? <Badge variant="secondary" className="text-xs px-1.5 py-0">auto</Badge>
                        : <Badge variant="outline" className="text-xs px-1.5 py-0 text-orange-600 border-orange-400">manual</Badge>
                      }
                    </div>
                    <div className="flex items-center gap-1.5">
                      {editingBad ? (
                        <div className="flex items-center gap-1">
                          <span className="text-muted-foreground">$</span>
                          <input
                            type="number"
                            step="0.01"
                            className="w-24 border rounded px-1 py-1 text-right text-base md:text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-primary"
                            value={badInputValue}
                            onChange={(e) => setBadInputValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                const val = parseFloat(badInputValue);
                                if (!isNaN(val) && val >= 0) setBadOverride(val);
                                else setBadOverride(null);
                                setEditingBad(false);
                              }
                              if (e.key === "Escape") {
                                setEditingBad(false);
                                setBadInputValue(badPrice.toFixed(2));
                              }
                            }}
                            autoFocus
                          />
                          <button
                            type="button"
                            className="text-xs text-green-600 hover:text-green-700 font-medium"
                            onClick={() => {
                              const val = parseFloat(badInputValue);
                              if (!isNaN(val) && val >= 0) setBadOverride(val);
                              else setBadOverride(null);
                              setEditingBad(false);
                            }}
                          >✓</button>
                          <button
                            type="button"
                            className="text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => {
                              setEditingBad(false);
                              setBadInputValue(badPrice.toFixed(2));
                            }}
                          >✕</button>
                        </div>
                      ) : (
                        <>
                          <span className="font-semibold">{formatCurrency(badPrice)}</span>
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground transition-colors"
                            title="Override BAD amount"
                            onClick={() => {
                              setBadInputValue(badPrice.toFixed(2));
                              setEditingBad(true);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {badOverride !== null && (
                            <button
                              type="button"
                              className="text-xs text-muted-foreground hover:text-destructive transition-colors"
                              title="Reset to auto"
                              onClick={() => {
                                setBadOverride(null);
                                setBadInputValue("");
                              }}
                            >↩</button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Tax */}
                <div className="text-sm">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Switch
                        checked={taxEnabled}
                        onCheckedChange={setTaxEnabled}
                        className="scale-75"
                      />
                      <span className={taxEnabled ? "text-muted-foreground" : "text-muted-foreground line-through"}>Sales Tax (materials)</span>
                      {taxSource === "auto" && taxCounty && (
                        <Badge variant="secondary" className="text-xs px-1.5 py-0 flex items-center gap-1">
                          <MapPin className="h-2.5 w-2.5" />
                          {taxCounty}
                        </Badge>
                      )}
                      {taxSource === "unknown" && (
                        <Badge variant="outline" className="text-xs px-1.5 py-0 text-amber-600 border-amber-300 flex items-center gap-1">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          Unknown zip
                        </Badge>
                      )}
                    </div>
                    <span className="font-semibold">{formatCurrency(tax)}</span>
                  </div>
                  {taxEnabled && (
                    <div className="flex items-center gap-1.5 justify-end">
                      <span className="text-xs text-muted-foreground">Rate:</span>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step={0.01}
                        value={taxRate}
                        onChange={(e) => { setTaxRate(parseFloat(e.target.value) || 0); setTaxSource("manual"); }}
                        className="h-9 md:h-7 w-24 text-base md:text-sm text-right"
                      />
                      <span className="text-xs text-muted-foreground">%</span>
                    </div>
                  )}
                </div>

                {discountAmt > 0 && (
                  <div className="flex justify-between text-sm items-center">
                    <span className="text-muted-foreground">
                      {discountLabel || (discountType === "percent" ? `Discount (${discountValue}%)` : "Discount")}
                    </span>
                    <span className="font-semibold text-green-700">− {formatCurrency(discountAmt)}</span>
                  </div>
                )}
                {stripeFeeEnabled && stripeFeeAmt > 0 && (
                  <div className="flex justify-between text-sm items-center">
                    <span className="text-muted-foreground">CC Processing Fee (2.9% + $0.30)</span>
                    <span className="font-semibold">{formatCurrency(stripeFeeAmt)}</span>
                  </div>
                )}
                <Separator />
                <div className="flex justify-between text-lg">
                  <span className="font-bold">Total</span>
                  <span className="font-bold text-green-600">{formatCurrency(total)}</span>
                </div>

                {/* Internal GP summary — not visible to client */}
                <div className="mt-3 pt-3 border-t border-dashed border-slate-200 space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Internal — Not Client Facing</p>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Pre-Markup Cost</span>
                    <span className="font-semibold">{formatCurrency(totalCost)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Projected GP $</span>
                    <span className="font-semibold text-green-700">{formatCurrency(grossProfit)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Projected GP %</span>
                    <span className="font-semibold text-green-700">{profitMargin.toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Projected Commission (7% of GP)</span>
                    <span className="font-semibold text-blue-600">{formatCurrency(grossProfit * 0.07)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Unsaved changes guard */}
      <Dialog open={showUnsavedDialog} onOpenChange={setShowUnsavedDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Unsaved changes</DialogTitle>
            <DialogDescription>You have unsaved work on this proposal. What would you like to do?</DialogDescription>
          </DialogHeader>
          <div className="flex gap-3 px-6 py-4">
            <Button variant="outline" className="flex-1" onClick={() => { setShowUnsavedDialog(false); navigate(`/clients/${clientId}`); }}>Leave</Button>
            <Button className="flex-1" onClick={() => { setShowUnsavedDialog(false); handleSaveProposal(); }}>Save</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Remove line item confirmation */}
      <Dialog open={!!pendingDeleteId} onOpenChange={(open) => { if (!open) setPendingDeleteId(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove item?</DialogTitle>
            <DialogDescription>
              {pendingDeleteId && (() => {
                const item = lineItems.find((i) => i.id === pendingDeleteId);
                return item ? `Are you sure you want to remove "${item.productName}" from this proposal?` : "Are you sure you want to remove this item?";
              })()}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-3 px-6 py-4">
            <Button variant="outline" onClick={() => setPendingDeleteId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { if (pendingDeleteId) { removeLineItem(pendingDeleteId); setPendingDeleteId(null); } }}>
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Savings & Fees Dialog */}
      <Dialog open={showSavingsDialog} onOpenChange={setShowSavingsDialog}>
        <DialogContent className="max-w-md p-0 gap-0">
          <DialogHeader className="px-6 py-5 border-b">
            <DialogTitle>Savings & Fees</DialogTitle>
            <DialogDescription>Apply a discount or pass the credit card processing fee to the client</DialogDescription>
          </DialogHeader>
          <div className="px-6 py-5 space-y-6">
            {/* Discount */}
            <div className="space-y-3">
              <p className="text-sm font-semibold">Discount</p>
              <div className="flex gap-2">
                <div className="flex border rounded-md overflow-hidden shrink-0">
                  <button
                    type="button"
                    className={`px-3 py-1.5 text-sm font-medium transition-colors ${discountType === "percent" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-accent"}`}
                    onClick={() => setDiscountType("percent")}
                  >%</button>
                  <button
                    type="button"
                    className={`px-3 py-1.5 text-sm font-medium transition-colors border-l ${discountType === "fixed" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-accent"}`}
                    onClick={() => setDiscountType("fixed")}
                  >$</button>
                </div>
                <Input
                  type="number"
                  min="0"
                  step={discountType === "percent" ? "0.1" : "1"}
                  value={discountValue || ""}
                  onChange={(e) => setDiscountValue(parseFloat(e.target.value) || 0)}
                  placeholder={discountType === "percent" ? "e.g. 5" : "e.g. 500"}
                  className="flex-1"
                />
              </div>
              {discountAmt > 0 && (
                <p className="text-xs text-muted-foreground">= {formatCurrency(discountAmt)} off subtotal</p>
              )}
              <div>
                <Label className="text-sm text-muted-foreground">Custom Label (optional)</Label>
                <Input
                  value={discountLabel}
                  onChange={(e) => setDiscountLabel(e.target.value)}
                  placeholder="e.g. Loyalty Discount, Promotional Offer…"
                  className="mt-1.5"
                />
              </div>
            </div>
            {/* Stripe processing fee */}
            <div className="space-y-2 border-t pt-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">Credit Card Processing Fee</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Passes Stripe fee (2.9% + $0.30) to client</p>
                </div>
                <input
                  type="checkbox"
                  id="builder-stripe-fee-toggle"
                  checked={stripeFeeEnabled}
                  onChange={(e) => setStripeFeeEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border cursor-pointer accent-primary"
                />
              </div>
              {stripeFeeEnabled && stripeFeeAmt > 0 && (
                <p className="text-xs text-muted-foreground bg-muted/50 rounded px-3 py-2">
                  Fee added to total: <span className="font-semibold text-foreground">{formatCurrency(stripeFeeAmt)}</span>
                </p>
              )}
            </div>
          </div>
          <div className="px-6 py-4 border-t flex justify-end">
            <Button onClick={() => setShowSavingsDialog(false)}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Custom Section Dialog */}
      <Dialog open={showAddSectionDialog} onOpenChange={setShowAddSectionDialog}>
        <DialogContent className="max-w-sm p-0 gap-0">
          <DialogHeader className="px-6 py-4 border-b">
            <DialogTitle>Add Section</DialogTitle>
            <DialogDescription>Name a new blank section to organize your proposal.</DialogDescription>
          </DialogHeader>
          <div className="px-6 py-4">
            <Input
              placeholder="e.g. Cleanup, Lighting, Extra Work"
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const name = newSectionName.trim();
                  if (!name) return;
                  if (!customSections.includes(name) && !lineItems.some((li) => li.category === name)) {
                    setCustomSections((prev) => [...prev, name]);
                    setSectionOrder((prev) => prev.includes(name) ? prev : [...prev, name]);
                  }
                  setShowAddSectionDialog(false);
                }
              }}
              autoFocus
            />
          </div>
          <div className="px-6 py-4 border-t flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowAddSectionDialog(false)}>Cancel</Button>
            <Button size="sm" onClick={() => {
              const name = newSectionName.trim();
              if (!name) return;
              if (!customSections.includes(name) && !lineItems.some((li) => li.category === name)) {
                setCustomSections((prev) => [...prev, name]);
                setSectionOrder((prev) => prev.includes(name) ? prev : [...prev, name]);
              }
              setShowAddSectionDialog(false);
            }}>Add Section</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* New Section Name Dialog */}
      <Dialog open={showNewSectionWizardDialog} onOpenChange={(open) => { if (!open) { setShowNewSectionWizardDialog(false); setNewSectionWizardName(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Name this section</DialogTitle>
            <DialogDescription>Give this {newSectionWizardTemplate?.category} section a unique name to tell it apart from the existing one.</DialogDescription>
          </DialogHeader>
          <div className="px-6 py-4 space-y-3">
            <Input
              placeholder={`e.g. Back ${newSectionWizardTemplate?.category ?? ""}`}
              value={newSectionWizardName}
              onChange={(e) => setNewSectionWizardName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleStartNewSectionWizard(); }}
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-3 px-6 py-4 border-t">
            <Button variant="outline" onClick={() => { setShowNewSectionWizardDialog(false); setNewSectionWizardName(""); }}>Cancel</Button>
            <Button onClick={handleStartNewSectionWizard} disabled={!newSectionWizardName.trim()}>Open Builder</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Section Confirmation Dialog */}
      <Dialog open={!!deletingCat} onOpenChange={(open) => { if (!open) setDeletingCat(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete section?</DialogTitle>
            <DialogDescription>
              This will remove all <strong>{deletingCat}</strong> line items from the proposal. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-3 px-6 py-4">
            <Button variant="outline" onClick={() => setDeletingCat(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { if (deletingCat) handleDeleteCategory(deletingCat); }}>Delete Section</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Item Picker Dialog */}
      <Dialog open={showItemPicker} onOpenChange={(o) => { setShowItemPicker(o); if (!o) setPickerCategory(""); }}>
        <DialogContent className="h-[90dvh] md:h-[85vh] flex flex-col p-0 gap-0" style={{ width: "95vw", maxWidth: 1100 }}>
          <DialogHeader className="px-4 md:px-6 py-4 md:py-5 pr-12 md:pr-16 border-b shrink-0">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <DialogTitle className="text-lg font-semibold">Add Item</DialogTitle>
                <DialogDescription className="mt-0.5">Pick a category, then tap a product to add it</DialogDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-amber-700 border-amber-300 hover:bg-amber-50 shrink-0 self-start"
                onClick={() => { setPickerCategory("__custom__"); resetCustomItem(); }}
              >
                <PenLine className="h-3.5 w-3.5" />
                Custom Item
              </Button>
            </div>
          </DialogHeader>
          <div className="flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden">
            {/* Categories: a side list on tablets/desktop; on phones it is the first screen and the products take over once one is picked */}
            <div className={`${pickerCategory ? "hidden md:flex" : "flex"} w-full md:w-52 min-h-0 flex-1 md:flex-none shrink-0 md:border-r bg-muted/30 flex-col`}>
              <p className="px-4 pt-4 pb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Categories</p>
              <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5 thin-scroll [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border/60">
                {categories.map((cat: any) => (
                  <button
                    key={cat.id}
                    onClick={() => setPickerCategory(cat.name)}
                    className={`w-full text-left px-3 py-3 md:py-2.5 rounded-lg text-base md:text-sm font-medium transition-all ${
                      pickerCategory === cat.name
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-foreground hover:bg-muted"
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
                {(() => {
                  const dbCatNames = categories.map((c: any) => c.name);
                  const proposalCats = [...new Set(lineItems.map((li) => li.category).filter(Boolean))] as string[];
                  const extraCats = proposalCats.filter((c) => !dbCatNames.includes(c) && !customSections.includes(c));
                  if (extraCats.length === 0) return null;
                  return (
                    <>
                      <p className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">In This Proposal</p>
                      {extraCats.map((cat) => (
                        <button
                          key={cat}
                          onClick={() => { resetCustomItem(); setCustomItem((prev) => ({ ...prev, category: cat })); setPickerCategory("__custom__"); }}
                          className={`w-full text-left px-3 py-3 md:py-2.5 rounded-lg text-base md:text-sm font-medium transition-all ${
                            pickerCategory === "__custom__" && customItem.category === cat
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-foreground hover:bg-muted"
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </>
                  );
                })()}
                {customSections.length > 0 && (
                  <>
                    <p className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">Custom Sections</p>
                    {customSections.map((s) => (
                      <button
                        key={s}
                        onClick={() => { setCustomItem((prev) => ({ ...prev, category: s })); setPickerCategory("__custom__"); }}
                        className={`w-full text-left px-3 py-3 md:py-2.5 rounded-lg text-base md:text-sm font-medium transition-all ${
                          pickerCategory === "__custom__" && customItem.category === s
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-foreground hover:bg-muted"
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* Products panel */}
            <div className={`${pickerCategory ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0 min-h-0 overflow-hidden`}>
              {pickerCategory && (
                <button type="button" onClick={() => setPickerCategory("")} className="md:hidden flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-primary border-b bg-muted/30 shrink-0">
                  <ArrowLeft className="h-4 w-4" />All categories
                </button>
              )}
              {pickerCategory === "__custom__" ? (
                <div className="flex-1 overflow-y-auto px-4 md:px-8 py-4 md:py-6 thin-scroll">
                  <div className="max-w-lg">
                    <p className="text-base font-semibold mb-0.5">Custom Item</p>
                    <p className="text-xs text-muted-foreground mb-5">Add a one-off product or service. It won't be saved to the catalog.</p>
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Item Name <span className="text-destructive">*</span></Label>
                          <Input
                            placeholder="e.g. Custom Lighting Install"
                            value={customItem.name}
                            onChange={(e) => setCustomItem((p) => ({ ...p, name: e.target.value }))}
                            className={customValidated && !customItem.name.trim() ? "border-red-400" : ""}
                          />
                          {customValidated && !customItem.name.trim() && <p className="text-xs text-red-500">Required</p>}
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Category <span className="text-destructive">*</span></Label>
                          <Input
                            placeholder="e.g. Landscaping, Lighting"
                            value={customItem.category}
                            onChange={(e) => setCustomItem((p) => ({ ...p, category: e.target.value }))}
                            className={customValidated && !customItem.category.trim() ? "border-red-400" : ""}
                          />
                          {customValidated && !customItem.category.trim() && <p className="text-xs text-red-500">Required</p>}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Quantity</Label>
                          <Input type="number" min={0} value={customItem.qty}
                            onChange={(e) => setCustomItem((p) => ({ ...p, qty: parseFloat(e.target.value) || 0 }))} />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Unit <span className="text-destructive">*</span></Label>
                          <Input placeholder="e.g. SF, LF, EA, HR" value={customItem.unit}
                            onChange={(e) => setCustomItem((p) => ({ ...p, unit: e.target.value }))}
                            className={customValidated && !customItem.unit.trim() ? "border-red-400" : ""} />
                          {customValidated && !customItem.unit.trim() && <p className="text-xs text-red-500">Required</p>}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Material Cost / Unit ($)</Label>
                          <Input type="number" min={0} step={0.01} value={customItem.materialCost}
                            onChange={(e) => setCustomItem((p) => ({ ...p, materialCost: parseFloat(e.target.value) || 0 }))} />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Labor Cost / Unit ($)</Label>
                          <Input type="number" min={0} step={0.01} value={customItem.laborCost}
                            onChange={(e) => setCustomItem((p) => ({ ...p, laborCost: parseFloat(e.target.value) || 0 }))} />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium">Markup (%)</Label>
                          <Input type="number" min={0} step={1} value={customItem.markup}
                            onChange={(e) => setCustomItem((p) => ({ ...p, markup: parseFloat(e.target.value) || 0 }))} />
                        </div>
                      </div>
                      {customCostPerUnit > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3 rounded-lg bg-muted/50 text-sm">
                          <span className="text-muted-foreground">Price / unit</span>
                          <span className="font-bold text-primary">{formatCurrency(customPricePerUnit)}</span>
                          <span className="text-muted-foreground">Line total</span>
                          <span className="font-bold">{formatCurrency((customItem.qty || 1) * customPricePerUnit)}</span>
                        </div>
                      )}
                      <Button className="w-full" onClick={handleAddCustomItem}>
                        <Plus className="h-4 w-4 mr-2" />
                        Add to Proposal
                      </Button>
                    </div>
                  </div>
                </div>
              ) : !pickerCategory ? (
                <div className="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground">
                  <p className="text-sm">← Select a category to browse products</p>
                </div>
              ) : (() => {
                const products = dbProducts.filter((p: any) => p.category?.name === pickerCategory);
                if (products.length === 0) return (
                  <div className="flex flex-col items-center justify-center h-full py-12 text-muted-foreground">
                    <Package className="h-8 w-8 mb-2 opacity-20" />
                    <p className="text-sm font-medium">No products in this category</p>
                    <p className="text-xs mt-1">Add products in the Admin Portal to use them here.</p>
                  </div>
                );
                return (
                  <>
                    <div className="px-4 md:px-6 pt-4 md:pt-5 pb-3 shrink-0 border-b">
                      <p className="text-base font-semibold">{pickerCategory}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{products.length} product{products.length !== 1 ? "s" : ""} — tap to add</p>
                    </div>
                    <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 md:py-5 thin-scroll [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border/60">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                        {products.map((product: any) => {
                          const materialCost = product.material_cost ?? 0;
                          const laborCost = product.labor_cost ?? 0;
                          const markup = product.markup_percentage ?? 0;
                          const costPerUnit = Math.round((materialCost + laborCost) * 100) / 100;
                          const pricePerUnit = Math.round(costPerUnit * (1 + markup / 100) * 100) / 100;
                          return (
                            <button
                              key={product.id}
                              onClick={() => {
                                addLineItem({
                                  category: pickerCategory,
                                  productName: product.name,
                                  description: product.description,
                                  quantity: 1,
                                  unit: product.unit ?? "",
                                  materialCost,
                                  laborCost,
                                  costPerUnit,
                                  markupPercent: markup,
                                  pricePerUnit,
                                  salesTaxApplicable: product.sales_tax_rate != null,
                                });
                                setShowItemPicker(false);
                                setPickerCategory("");
                              }}
                              className="text-left p-4 md:p-5 rounded-xl border-2 border-border hover:border-primary hover:bg-primary/5 transition-all group flex flex-col gap-2"
                            >
                              <div className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors leading-snug">{product.name}</div>
                              {product.description && (
                                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{product.description}</p>
                              )}
                              <div className="flex items-baseline gap-1 pt-1 mt-auto border-t border-border/50">
                                <span className="text-sm font-bold text-primary">{formatCurrency(pricePerUnit)}</span>
                                <span className="text-xs text-muted-foreground">/ {product.unit || "unit"}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Wizard Dialog */}
      <Dialog open={showWizard} onOpenChange={(open) => { setShowWizard(open); if (!open) { setSelectedCategory(""); setActiveTemplate(null); } }}>
        <DialogContent className="max-w-[900px] w-[96vw] md:w-[92vw] h-[92dvh] md:h-[90vh] flex flex-col p-0 gap-0">
          <DialogHeader className="shrink-0 bg-white border-b px-4 py-4 pr-12 md:px-8 md:py-6 rounded-t-lg">
            <DialogTitle className="text-lg md:text-xl font-bold">{wizardTargetCategory || wizardType} — {activeTemplate?.name ?? `${wizardType} Builder`}</DialogTitle>
            <DialogDescription className="text-sm">
              Answer each question below — your estimate items will be calculated automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeTemplate ? (
            <TemplateWizard
              template={activeTemplate}
              dbProducts={dbProducts}
              wizardVariants={wizardVariants}
              onComplete={addLineItemsFromWizard}
              initialData={wizardInputs[wizardTargetCategory] ?? undefined}
              onCancel={() => {
                setShowWizard(false);
                setSelectedCategory("");
                setActiveTemplate(null);
              }}
            />
          ) : wizardType === "Concrete" ? (
            // Legacy fallback — replaced once Concrete template is confirmed in DB
            <ConcreteWizard
              onComplete={addLineItemsFromWizard}
              onCancel={() => {
                setShowWizard(false);
                setSelectedCategory("");
              }}
            />
          ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}