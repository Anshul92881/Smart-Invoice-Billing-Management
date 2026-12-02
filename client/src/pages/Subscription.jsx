import { useEffect, useMemo, useRef, useState } from "react";
import api from "../services/api";
import toast from "react-hot-toast";
import { createPortal } from "react-dom";

import {
  Crown,
  IndianRupee,
  CalendarClock,
  CreditCard,
  RefreshCcw,
  Building2,
  CheckCircle2,
  XCircle,
  Plus,
  PackageCheck,
  Search,
  X,
  ChevronDown,
  Save,
  Activity,
  Download,
} from "lucide-react";

function getPlanDuration(plan) {
  const durationValue = Number(plan?.duration_value);
  const durationUnit = plan?.duration_unit;

  if (
    Number.isInteger(durationValue) &&
    durationValue >= 0 &&
    ["day", "month", "year"].includes(durationUnit)
  ) {
    return {
      value: durationValue,
      unit: durationUnit,
    };
  }

  const legacyCycles = {
    monthly: { value: 1, unit: "month" },
    quarterly: { value: 3, unit: "month" },
    half_yearly: { value: 6, unit: "month" },
    yearly: { value: 1, unit: "year" },
    "1_month": { value: 1, unit: "month" },
    "3_months": { value: 3, unit: "month" },
    "6_months": { value: 6, unit: "month" },
    "1_year": { value: 1, unit: "year" },
  };

  const customDuration = String(plan?.billing_cycle || "").match(
    /^(\d+)_(day|month|year)s?$/,
  );

  if (customDuration) {
    return {
      value: Number(customDuration[1]),
      unit: customDuration[2],
    };
  }

  if (legacyCycles[plan?.billing_cycle]) {
    return legacyCycles[plan.billing_cycle];
  }

  if (Number(plan?.validity_days || plan?.trial_days) > 0) {
    return {
      value: Number(plan.validity_days || plan.trial_days),
      unit: "day",
    };
  }

  return {
    value: 0,
    unit: "month",
  };
}

function formatPlanDuration(plan) {
  const { value, unit } = getPlanDuration(plan);

  if (value === 0) {
    return "No duration extension";
  }

  const label = unit.charAt(0).toUpperCase() + unit.slice(1);

  return `${value} ${label}${value === 1 ? "" : "s"}`;
}

function durationToDays(value, unit) {
  const amount = Number(value || 0);
  if (unit === "year") return amount * 365;
  if (unit === "month") return amount * 30;
  return amount;
}

function formatDate(date) {
  if (!date) return "-";
  return String(date).slice(0, 10);
}

function getValidTillDate(subscription) {
  if (!subscription) return "-";

  return formatDate(
    subscription.valid_until ||
      subscription.end_date ||
      subscription.renewal_date ||
      subscription.trial_end_date,
  );
}

function isFreePlan(plan) {
  return (
    plan?.plan_type === "free" ||
    plan?.is_free === 1 ||
    Number(plan?.price || 0) === 0
  );
}

function isFreeSubscription(subscription) {
  return (
    subscription?.plan_type === "free" ||
    subscription?.is_free === 1 ||
    Number(subscription?.price || 0) === 0
  );
}

function getSubscriptionSummary(subscriptions = []) {
  const companyIds = new Set();
  const activeCompanyIds = new Set();
  const freeCompanyIds = new Set();

  subscriptions.forEach((subscription) => {
    const companyId = Number(subscription.company_id);

    if (!Number.isInteger(companyId) || companyId <= 0) {
      return;
    }

    companyIds.add(companyId);

    if (Number(subscription.is_current) === 1) {
      activeCompanyIds.add(companyId);

      if (isFreeSubscription(subscription)) {
        freeCompanyIds.add(companyId);
      }
    }
  });

  const inactiveSubscriptions = [...companyIds].filter(
    (companyId) => !activeCompanyIds.has(companyId),
  ).length;

  return {
    totalSubscriptions: companyIds.size,
    activeSubscriptions: activeCompanyIds.size,
    freeSubscriptions: freeCompanyIds.size,
    inactiveSubscriptions,
  };
}

// Subscription collections: paid records only; sum integer paise.
function getPaidPayments(records = []) {
  return records.filter(
    (item) =>
      String(item.payment_status || "")
        .trim()
        .toLowerCase() === "paid",
  );
}

function getPaymentPaise(value) {
  const text = String(value ?? "").trim();
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = text.replace(/^-/, "").split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? (negative ? -paise : paise) : null;
}

function sumPaymentAmounts(records) {
  return (
    records.reduce(
      (total, item) => total + (getPaymentPaise(item.amount) ?? 0),
      0,
    ) / 100
  );
}

function Subscriptions() {
  const [plans, setPlans] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [payments, setPayments] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [subscriptionSearch, setSubscriptionSearch] = useState("");
  const [modalType, setModalType] = useState(null);
  const [modalSearch, setModalSearch] = useState("");
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState(null);
  const [subscriptionPage, setSubscriptionPage] = useState(1);
  const [planStatusFilter, setPlanStatusFilter] = useState("active");

  const tableLimit = 5;

  const initialPlanForm = {
    plan_name: "",
    plan_type: "paid",
    price: "",
    duration_value: "1",
    duration_unit: "month",
    max_branches: "2",
    features: "",
    is_default: 0,
  };

  const [planForm, setPlanForm] = useState(initialPlanForm);

  const [subscriptionForm, setSubscriptionForm] = useState({
    company_id: "",
    plan_id: "",
    auto_renewal: 1,
  });

  const filteredSubscriptions = useMemo(() => {
    const keyword = subscriptionSearch.trim().toLowerCase();

    if (!keyword) return subscriptions;

    return subscriptions.filter((subscription) =>
      `${subscription.company_name || ""} ${subscription.plan_name || ""} ${
        subscription.status || ""
      } ${formatPlanDuration(subscription)}`
        .toLowerCase()
        .includes(keyword),
    );
  }, [subscriptions, subscriptionSearch]);

  const paginatedSubscriptions = useMemo(() => {
    const start = (subscriptionPage - 1) * tableLimit;
    return filteredSubscriptions.slice(start, start + tableLimit);
  }, [filteredSubscriptions, subscriptionPage]);

  const subscriptionTotalPages = Math.max(
    1,
    Math.ceil(filteredSubscriptions.length / tableLimit),
  );

  // Data refresh ke baad records kam ho jayein to khali page par na rahe
  useEffect(() => {
    if (subscriptionPage > subscriptionTotalPages) {
      setSubscriptionPage(subscriptionTotalPages);
    }
  }, [subscriptionPage, subscriptionTotalPages]);

  const fetchData = async () => {
    try {
      const [plansRes, companiesRes, subsRes, paymentsRes, invoicesRes] =
        await Promise.all([
          api.get("/subscriptions/plans"),
          api.get("/companies"),
          api.get("/subscriptions"),
          api.get("/subscriptions/payments/all"),
          api.get("/subscriptions/invoices/all"),
        ]);

      setPlans(
        Array.isArray(plansRes.data)
          ? plansRes.data
          : plansRes.data.plans || [],
      );

      setCompanies(
        Array.isArray(companiesRes.data)
          ? companiesRes.data
          : companiesRes.data.companies || [],
      );

      setSubscriptions(
        Array.isArray(subsRes.data)
          ? subsRes.data
          : subsRes.data.subscriptions || [],
      );

      setPayments(
        Array.isArray(paymentsRes.data)
          ? paymentsRes.data
          : paymentsRes.data.payments || [],
      );

      setInvoices(
        Array.isArray(invoicesRes.data)
          ? invoicesRes.data
          : invoicesRes.data.invoices || [],
      );
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Failed to fetch subscriptions",
      );
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const updatePlanField = (name, value) => {
    setPlanForm((prev) => ({ ...prev, [name]: value }));
  };

  const updateSubscriptionField = (name, value) => {
    setSubscriptionForm((prev) => ({ ...prev, [name]: value }));
  };

  const closePlanModal = () => {
    setShowPlanModal(false);
    setEditingPlanId(null);
    setPlanForm(initialPlanForm);
  };

  const openEditPlan = (plan) => {
    const duration = getPlanDuration(plan);

    setEditingPlanId(plan.id);
    setPlanForm({
      plan_name: plan.plan_name || "",
      plan_type: isFreePlan(plan) ? "free" : "paid",
      price: isFreePlan(plan) ? "0" : plan.price || "",
      duration_value: String(duration.value),
      duration_unit: duration.unit,
      max_branches: String(plan.max_branches ?? 0),
      features: plan.features || "",
      is_default: isFreePlan(plan) ? 1 : 0,
    });
    setShowPlanModal(true);
  };

  const savePlan = async (e) => {
    e.preventDefault();

    const planName = planForm.plan_name.trim();
    const price = Number(planForm.price);
    const durationValue = Number(planForm.duration_value);
    const maxBranches = Number(planForm.max_branches);

    if (!planName) {
      toast.error("Plan name is required");
      return;
    }

    if (
      planForm.plan_type === "paid" &&
      (!Number.isFinite(price) || price <= 0)
    ) {
      toast.error("Valid plan price is required");
      return;
    }

    if (
      planForm.duration_value === "" ||
      !Number.isInteger(durationValue) ||
      durationValue < 0
    ) {
      toast.error("Plan duration must be 0 or a positive whole number");
      return;
    }

    if (
      planForm.max_branches === "" ||
      !Number.isInteger(maxBranches) ||
      maxBranches < 0
    ) {
      toast.error("Max branches must be 0 or a positive whole number");
      return;
    }

    if (durationValue === 0 && maxBranches === 0) {
      toast.error(
        "Duration or max branches, at least one must be greater than 0",
      );
      return;
    }

    try {
      const payload = {
        ...planForm,
        plan_name: planName,
        price: planForm.plan_type === "free" ? 0 : price,
        duration_value: durationValue,
        duration_unit: planForm.duration_unit,

        billing_cycle:
          planForm.plan_type === "paid"
            ? `${durationValue}_${planForm.duration_unit}`
            : null,

        validity_days: durationToDays(durationValue, planForm.duration_unit),

        // Remove this compatibility field after backend migration is complete.
        trial_days:
          planForm.plan_type === "free"
            ? durationToDays(durationValue, planForm.duration_unit)
            : 0,

        max_branches: maxBranches,
        is_default: planForm.plan_type === "free" ? 1 : 0,
      };

      if (editingPlanId) {
        await api.put(`/subscriptions/plans/${editingPlanId}`, payload);

        toast.success("Plan updated successfully");
      } else {
        await api.post("/subscriptions/plans", payload);
        toast.success("Plan created successfully");
      }

      closePlanModal();
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save plan");
    }
  };

  const assignSubscription = async (e) => {
    e.preventDefault();

    if (!subscriptionForm.company_id || !subscriptionForm.plan_id) {
      toast.error("Company and plan are required");
      return;
    }

    try {
      await api.post("/subscriptions", subscriptionForm);
      toast.success("Subscription assigned successfully");

      setSubscriptionForm({
        company_id: "",
        plan_id: "",
        auto_renewal: 1,
      });

      fetchData();
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Failed to assign subscription",
      );
    }
  };

  const toggleAutoRenewal = async (subscription) => {
    try {
      await api.put(`/subscriptions/${subscription.id}/auto-renewal`, {
        auto_renewal: subscription.auto_renewal ? 0 : 1,
      });

      fetchData();
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Failed to update auto renewal",
      );
    }
  };

  const generateInvoice = async (subscriptionId) => {
    try {
      await api.post("/subscriptions/invoices", {
        subscription_id: subscriptionId,
      });

      toast.success("Invoice generated");
      fetchData();
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Failed to generate invoice",
      );
    }
  };

  const activatePlan = async (id) => {
    try {
      await api.patch(`/subscriptions/plans/${id}/activate`);
      toast.success("Plan activated successfully");
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to activate plan");
    }
  };

  const downloadInvoice = async (invoice) => {
    try {
      const res = await api.get(
        `/subscriptions/invoices/${invoice.id}/download`,
        {
          responseType: "blob",
        },
      );

      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");

      link.href = blobUrl;
      link.setAttribute(
        "download",
        `${invoice.invoice_number || "subscription-invoice"}.pdf`,
      );

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.URL.revokeObjectURL(blobUrl);
    } catch (error) {
      toast.error(error.response?.data?.message || "Invoice download failed");
    }
  };

  const deletePlan = (id) => {
    toast(
      (t) => (
        <div className="flex min-w-[300px] flex-col gap-3">
          <div>
            <p className="font-semibold text-slate-900">Deactivate Plan?</p>

            <p className="mt-1 text-sm text-slate-600">
              Are you sure you want to deactivate this plan?
            </p>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => toast.dismiss(t.id)}
              className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={async () => {
                toast.dismiss(t.id);

                try {
                  await api.delete(`/subscriptions/plans/${id}`);
                  toast.success("Plan deactivated successfully");
                  fetchData();
                } catch (error) {
                  toast.error(
                    error.response?.data?.message ||
                      "Failed to deactivate plan",
                  );
                }
              }}
              className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white"
            >
              Deactivate
            </button>
          </div>
        </div>
      ),
      {
        duration: Infinity,
      },
    );
  };

  const paidPayments = getPaidPayments(payments);
  const totalRevenue = sumPaymentAmounts(paidPayments);

  // These cards count plan definitions, not companies or assignments.
  const totalSubscriptions = plans.length;
  const activeSubscriptions = plans.filter(
    (plan) => String(plan.status || "active").toLowerCase() === "active",
  ).length;
  const freeSubscriptions = plans.filter(
    (plan) => Number(plan.is_default) === 1 && isFreePlan(plan),
  ).length;

  const safeCompanies = Array.isArray(companies)
    ? companies.filter(
        (company) => String(company.status).toLowerCase() === "active",
      )
    : [];

  const visiblePlans = plans.filter((plan) => {
    if (planStatusFilter === "all") return true;
    return (plan.status || "active") === planStatusFilter;
  });

  const activePlanCount = plans.filter(
    (plan) => (plan.status || "active") !== "inactive",
  ).length;

  const inactivePlanCount = plans.filter(
    (plan) => (plan.status || "active") === "inactive",
  ).length;

  return (
    <div className="w-full min-w-0 space-y-5 overflow-x-hidden text-slate-900 dark:text-slate-100">
      <div className="px-1">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Crown size={17} />
              Workspace / Subscriptions
            </div>

            <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">
              Subscription Management
            </h1>

            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Create plans, assign subscriptions, manage renewals and branch
              license limits.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Building2 size={20} />}
          title="Total Subscription Plans"
          value={totalSubscriptions}
          color="bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
          onClick={() => setModalType("total")}
        />

        <StatCard
          icon={<CheckCircle2 size={20} />}
          title="Active Plans"
          value={activeSubscriptions}
          color="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700"
          onClick={() => setModalType("active")}
        />

        <StatCard
          icon={<CalendarClock size={20} />}
          title="Default Free Plans"
          value={freeSubscriptions}
          color="bg-amber-50 dark:bg-amber-950/40 text-amber-700"
          onClick={() => setModalType("free")}
        />

        <StatCard
          icon={<IndianRupee size={20} />}
          title="Paid Revenue"
          value={`₹ ${Number(totalRevenue || 0).toFixed(2)}`}
          color="bg-purple-50 dark:bg-purple-950/40 text-purple-700"
          onClick={() => setModalType("revenue")}
        />
      </div>

      <form
        onSubmit={assignSubscription}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <FormHeader
          icon={<CreditCard size={20} className="text-blue-600" />}
          title="Assign Subscription"
          subtitle="Select company, plan and auto-renewal preference."
        />

        <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px_auto]">
          <Field label="Company">
            <CustomSelect
              value={subscriptionForm.company_id}
              onChange={(value) => updateSubscriptionField("company_id", value)}
              searchable
              placeholder="Select Company"
              options={safeCompanies.map((company) => ({
                value: company.id,
                label:
                  company.name || company.company_name || "Unnamed Company",
                subLabel: company.email || "No email",
              }))}
            />
          </Field>

          <Field label="Plan">
            <CustomSelect
              value={subscriptionForm.plan_id}
              onChange={(value) => {
                updateSubscriptionField("plan_id", value);

                const selectedPlan = plans.find(
                  (plan) => String(plan.id) === String(value),
                );

                if (isFreePlan(selectedPlan)) {
                  updateSubscriptionField("auto_renewal", 0);
                }
              }}
              searchable
              placeholder="Select Plan"
              options={plans
                .filter(
                  (plan) =>
                    (plan.status || "active") !== "inactive" &&
                    !isFreePlan(plan),
                )
                .map((plan) => ({
                  value: plan.id,
                  label: plan.plan_name,
                  subLabel: `₹${Number(plan.price || 0).toFixed(2)} / ${formatPlanDuration(plan)} / ${plan.max_branches ?? 0} Branch(es)`,
                }))}
            />
          </Field>

          <Field label="Auto Renewal">
            <CustomSelect
              value={subscriptionForm.auto_renewal}
              onChange={(value) =>
                updateSubscriptionField("auto_renewal", Number(value))
              }
              options={[
                { value: 1, label: "Enabled" },
                { value: 0, label: "Disabled" },
              ]}
            />
          </Field>

          <button
            type="submit"
            className="flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
          >
            <CheckCircle2 size={16} />
            Assign Subscription
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
              Available Plans
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              All SaaS plans created by SuperAdmin.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPlanStatusFilter("active")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                planStatusFilter === "active"
                  ? "bg-blue-600 text-white"
                  : "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70"
              }`}
            >
              Active Plans ({activePlanCount})
            </button>

            <button
              type="button"
              onClick={() => setPlanStatusFilter("inactive")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                planStatusFilter === "inactive"
                  ? "bg-slate-700 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              Inactive Plans ({inactivePlanCount})
            </button>

            <button
              type="button"
              onClick={() => setShowPlanModal(true)}
              className="flex w-fit items-center gap-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 px-4 py-2 text-sm font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70"
            >
              <Plus size={16} />
              New Plan
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {visiblePlans.map((plan) => (
            <div
              key={plan.id}
              className="flex h-full min-w-0 flex-col rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm dark:border-slate-800 dark:from-slate-800/40 dark:to-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                      {plan.plan_name}
                    </h3>
                    {isFreePlan(plan) && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                        Default
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {isFreePlan(plan) ? "Free Plan" : "Paid Plan"}
                  </p>
                </div>

                <div
                  className={`rounded-full px-3 py-1 text-sm font-semibold ${
                    (plan.status || "active") === "inactive"
                      ? "bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-300"
                      : "bg-green-100 text-green-700"
                  }`}
                >
                  {(plan.status || "active") === "inactive"
                    ? "Inactive"
                    : "Active"}
                </div>
              </div>

              <div className="mt-4">
                <span className="text-2xl font-semibold text-slate-900 dark:text-white">
                  {isFreePlan(plan)
                    ? "Free"
                    : `₹${Number(plan.price || 0).toFixed(2)}`}
                </span>
              </div>

              <div className="mt-4 space-y-2 text-sm font-normal text-slate-600 dark:text-slate-300">
                <p>
                  <CalendarClock size={14} className="mr-2 inline" />
                  Plan Duration: {formatPlanDuration(plan)}
                </p>
                <p>
                  <Building2 size={14} className="mr-2 inline" />
                  Branch Limit: {plan.max_branches ?? 0}
                </p>
              </div>

              <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="mb-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => openEditPlan(plan)}
                    className="flex-1 rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
                  >
                    Edit
                  </button>

                  {(plan.status || "active") === "inactive" ? (
                    <button
                      type="button"
                      onClick={() => activatePlan(plan.id)}
                      className="flex-1 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-300"
                    >
                      Activate
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => deletePlan(plan.id)}
                      className="flex-1 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-100 dark:bg-rose-950/20 dark:text-rose-300"
                    >
                      Deactivate
                    </button>
                  )}
                </div>
                {(plan.features || "")
                  .split(",")
                  .filter(Boolean)
                  .map((feature) => (
                    <p
                      key={feature}
                      className="mb-2 flex items-center gap-2 text-sm font-normal text-slate-600 dark:text-slate-300"
                    >
                      <CheckCircle2 size={14} className="text-emerald-600" />
                      {feature.trim()}
                    </p>
                  ))}

                {!plan.features && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No features added.
                  </p>
                )}
              </div>
            </div>
          ))}

          {visiblePlans.length === 0 && (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {planStatusFilter === "inactive"
                ? "No inactive plans found."
                : "No active plans found."}
            </p>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <div className="border-b border-slate-200 dark:border-slate-800 p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                Company Subscriptions
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Manage assigned plans, renewals and billing actions.
              </p>
            </div>

            <div className="relative w-full lg:w-80">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />

              <input
                type="text"
                value={subscriptionSearch}
                onChange={(e) => {
                  setSubscriptionSearch(e.target.value);
                  setSubscriptionPage(1);
                }}
                placeholder="Search company/plan"
                className="subscription-input !pl-10"
              />
            </div>
          </div>
        </div>

        <SubscriptionsTable
          subscriptions={paginatedSubscriptions}
          toggleAutoRenewal={toggleAutoRenewal}
          invoices={invoices}
          generateInvoice={generateInvoice}
          downloadInvoice={downloadInvoice}
          subscriptionSearch={subscriptionSearch}
        />

        <Pagination
          page={subscriptionPage}
          totalPages={subscriptionTotalPages}
          totalRecords={filteredSubscriptions.length}
          setPage={setSubscriptionPage}
        />
      </div>

      {showPlanModal && (
        <CreatePlanModal
          editingPlanId={editingPlanId}
          planForm={planForm}
          updatePlanField={updatePlanField}
          onSubmit={savePlan}
          onClose={closePlanModal}
        />
      )}

      {modalType && (
        <SubscriptionStatsModal
          type={modalType}
          plans={plans}
          subscriptions={subscriptions}
          payments={payments}
          search={modalSearch}
          setSearch={setModalSearch}
          onClose={() => {
            setModalType(null);
            setModalSearch("");
          }}
        />
      )}

      <style>{`
        .subscription-input {
          width: 100%;
          border: 1px solid #cbd5e1;
          padding: 10px 12px;
          border-radius: 12px;
          font-size: 14px;
          font-weight: 400;
          color: #334155;
          outline: none;
          background: #ffffff;
        }

        .subscription-input::placeholder {
          color: #94a3b8;
        }

        .subscription-input:focus {
          border-color: #2563eb;
          box-shadow: 0 0 0 3px #dbeafe;
        }

        .dark .subscription-input {
          border-color: #334155;
          background: #0f172a;
          color: #e2e8f0;
        }

        .dark .subscription-input::placeholder {
          color: #64748b;
        }

        .dark .subscription-input:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 3px rgba(30, 64, 175, 0.35);
        }
      `}</style>
    </div>
  );
}

function CreatePlanModal({
  editingPlanId,
  planForm,
  updatePlanField,
  onSubmit,
  onClose,
}) {
  return createPortal(
    <div className="fixed inset-0 z-[60000] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between shrink-0 border-b border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="shrink-0 rounded-xl bg-slate-100 p-3 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <PackageCheck size={22} />
            </div>

            <div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                {editingPlanId ? "Edit Plan" : "Create New Plan"}
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Configure plan type, validity and branch allowance.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-600 shadow-sm transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="overflow-auto p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
            <div className="md:col-span-3">
              <Input
                label="Plan Name"
                name="plan_name"
                value={planForm.plan_name}
                onChange={(e) => updatePlanField("plan_name", e.target.value)}
                placeholder="Basic Plan"
              />
            </div>

            <div className="md:col-span-3">
              <Field label="Plan Type">
                <CustomSelect
                  value={planForm.plan_type}
                  onChange={(value) => {
                    updatePlanField("plan_type", value);
                    if (value === "free") {
                      updatePlanField("price", "0");
                      updatePlanField("duration_value", "30");
                      updatePlanField("duration_unit", "day");
                      updatePlanField("is_default", 1);
                    } else {
                      updatePlanField("duration_value", "1");
                      updatePlanField("duration_unit", "month");
                      updatePlanField("is_default", 0);
                    }
                  }}
                  options={[
                    { value: "free", label: "Free Plan" },
                    { value: "paid", label: "Paid Plan" },
                  ]}
                />
              </Field>
            </div>

            {planForm.plan_type === "paid" && (
              <div className="md:col-span-3">
                <Input
                  label="Price"
                  type="number"
                  name="price"
                  value={planForm.price}
                  onChange={(e) => updatePlanField("price", e.target.value)}
                  placeholder="999"
                />
              </div>
            )}

            <div
              className={
                planForm.plan_type === "free"
                  ? "md:col-span-2"
                  : "md:col-span-3"
              }
            >
              <Field label="Plan Duration">
                <div
                  className={`grid gap-2 ${
                    planForm.plan_type === "free"
                      ? "grid-cols-[minmax(0,1fr)_105px]"
                      : "grid-cols-[minmax(0,1fr)_140px]"
                  }`}
                >
                  <input
                    type="number"
                    min="0"
                    step="1"
                    name="duration_value"
                    value={planForm.duration_value}
                    onChange={(e) =>
                      updatePlanField("duration_value", e.target.value)
                    }
                    placeholder="Duration"
                    className="subscription-input"
                  />

                  <CustomSelect
                    value={planForm.duration_unit}
                    onChange={(value) =>
                      updatePlanField("duration_unit", value)
                    }
                    options={[
                      { value: "day", label: "Days" },
                      { value: "month", label: "Months" },
                      { value: "year", label: "Years" },
                    ]}
                  />
                </div>
              </Field>
            </div>

            <div
              className={
                planForm.plan_type === "free"
                  ? "md:col-span-1"
                  : "md:col-span-2"
              }
            >
              <Input
                label="Max Branches"
                type="number"
                name="max_branches"
                min="0"
                step="1"
                value={planForm.max_branches}
                onChange={(e) =>
                  updatePlanField("max_branches", e.target.value)
                }
                placeholder="0"
              />
            </div>

            <div
              className={
                planForm.plan_type === "free"
                  ? "md:col-span-3"
                  : "md:col-span-4"
              }
            >
              <Input
                label="Features"
                name="features"
                value={planForm.features}
                onChange={(e) => updatePlanField("features", e.target.value)}
                placeholder="Invoices, Reports, GST, Payments"
              />
            </div>
          </div>

          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-slate-200 dark:border-slate-800 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <X size={16} />
              Cancel
            </button>

            <button
              type="submit"
              className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Save size={17} />
              {editingPlanId ? "Update Plan" : "Save Plan"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

function SubscriptionsTable({
  subscriptions,
  toggleAutoRenewal,
  generateInvoice,
  invoices,
  downloadInvoice,
  subscriptionSearch,
}) {
  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full table-auto text-left text-sm [&_th]:p-4 [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap [&_td]:align-middle">
        <thead className="bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
          <tr>
            <TableHead title="Company" />
            <TableHead title="Plan" />
            <TableHead title="Amount" />
            <TableHead title="Status" />
            <TableHead title="Valid Till" />
            <TableHead title="Auto Renewal" />
            <TableHead title="Billing Action" />
          </tr>
        </thead>

        <tbody>
          {subscriptions.map((subscription) => {
            const invoice = invoices.find(
              (item) =>
                Number(item.subscription_id) === Number(subscription.id),
            );

            const isCurrent = Number(subscription.is_current) === 1;
            const isPrevious = !isCurrent && subscription.status === "active";
            const isFree = isFreeSubscription(subscription);

            return (
              <tr
                key={subscription.id}
                className="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <td className="p-4 font-semibold text-slate-900 dark:text-white">
                  {subscription.company_name || "-"}
                </td>

                <td className="whitespace-nowrap p-4">
                  <p className="font-medium text-slate-800 dark:text-slate-100">
                    {subscription.plan_name || "-"}
                  </p>

                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {formatPlanDuration(subscription)}
                  </p>
                </td>

                <td className="p-4 font-medium text-slate-900 dark:text-white">
                  {isFree
                    ? "Free"
                    : `₹ ${Number(subscription.price || 0).toFixed(2)}`}
                </td>

                <td className="p-4">
                  <StatusBadge
                    status={
                      isCurrent
                        ? "current"
                        : isPrevious
                          ? "previous"
                          : subscription.status
                    }
                  />
                </td>

                <td className="p-4 font-medium text-slate-600 dark:text-slate-300">
                  {getValidTillDate(subscription)}
                </td>

                <td className="p-4">
                  {!isCurrent ? (
                    <span className="text-sm font-medium text-slate-400">
                      Not current
                    </span>
                  ) : isFree ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                      <XCircle size={12} />
                      Disabled
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleAutoRenewal(subscription)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium ${
                        subscription.auto_renewal
                          ? "bg-green-50 text-green-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-300"
                      }`}
                    >
                      {subscription.auto_renewal ? (
                        <RefreshCcw size={12} />
                      ) : (
                        <XCircle size={12} />
                      )}

                      {subscription.auto_renewal ? "Enabled" : "Disabled"}
                    </button>
                  )}
                </td>

                <td className="p-4">
                  <div className="flex flex-nowrap items-center gap-2">
                    {!invoice && subscription.status === "pending_payment" && (
                      <button
                        type="button"
                        onClick={() => generateInvoice(subscription.id)}
                        className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
                      >
                        Generate Invoice
                      </button>
                    )}

                    {invoice && (
                      <button
                        type="button"
                        onClick={() => downloadInvoice(invoice)}
                        title="Download invoice"
                        aria-label="Download invoice"
                        className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
                      >
                        <Download size={16} className="shrink-0" />
                        Invoice
                      </button>
                    )}

                    {!invoice && subscription.status !== "pending_payment" && (
                      <span className="text-sm font-semibold text-slate-400">
                        -
                      </span>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}

          {subscriptions.length === 0 && (
            <tr>
              <td
                colSpan="7"
                className="p-8 text-center text-slate-500 dark:text-slate-400"
              >
                {subscriptionSearch
                  ? "No matching subscriptions found."
                  : "No subscriptions found."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "Select",
  searchable = false,
}) {
  const [open, setOpen] = useState(false);
  const [selectSearch, setSelectSearch] = useState("");
  const [dropdownStyle, setDropdownStyle] = useState({});

  const buttonRef = useRef(null);
  const searchInputRef = useRef(null);
  const dropdownRef = useRef(null);

  const selected = options.find(
    (option) => String(option.value) === String(value),
  );

  const filteredOptions = options.filter((option) =>
    `${option.label || ""} ${option.subLabel || ""}`
      .toLowerCase()
      .includes(selectSearch.toLowerCase()),
  );

  const updateDropdownPosition = () => {
    if (!buttonRef.current) return;

    const rect = buttonRef.current.getBoundingClientRect();
    const dropdownHeight = searchable
      ? 330
      : Math.min(options.length * 46 + 16, 240);

    const spaceBelow = window.innerHeight - rect.bottom;
    const shouldOpenUp =
      spaceBelow < dropdownHeight + 12 && rect.top > dropdownHeight;

    setDropdownStyle({
      position: "fixed",
      left: Math.max(
        12,
        Math.min(
          rect.left,
          window.innerWidth - Math.min(rect.width, window.innerWidth - 24) - 12,
        ),
      ),
      top: shouldOpenUp ? rect.top - dropdownHeight - 8 : rect.bottom + 8,
      width: Math.min(rect.width, window.innerWidth - 24),
      maxHeight: dropdownHeight,
      zIndex: 70000,
    });
  };

  useEffect(() => {
    if (!open) return;

    updateDropdownPosition();
    searchInputRef.current?.focus({ preventScroll: true });

    const handleClickOutside = (e) => {
      if (
        buttonRef.current?.contains(e.target) ||
        dropdownRef.current?.contains(e.target)
      ) {
        return;
      }

      setOpen(false);
      setSelectSearch("");
    };

    window.addEventListener("scroll", updateDropdownPosition, true);
    window.addEventListener("resize", updateDropdownPosition);
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      window.removeEventListener("scroll", updateDropdownPosition, true);
      window.removeEventListener("resize", updateDropdownPosition);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open, options.length, searchable]);

  const handleSelect = (selectedValue) => {
    onChange(selectedValue);
    setOpen(false);
    setSelectSearch("");
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-left text-sm font-normal text-slate-700 dark:text-slate-200 shadow-sm outline-none transition hover:border-blue-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
      >
        <span className="min-w-0 truncate">
          {selected?.label || placeholder}
        </span>

        <ChevronDown
          size={17}
          className={`shrink-0 text-slate-400 transition ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={dropdownRef}
            style={dropdownStyle}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            {searchable && (
              <div className="border-b border-slate-100 p-2 dark:border-slate-800">
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  />

                  <input
                    type="text"
                    value={selectSearch}
                    onChange={(e) => setSelectSearch(e.target.value)}
                    placeholder="Search..."
                    ref={searchInputRef}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm font-normal text-slate-700 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-900 dark:focus:ring-blue-950/50"
                  />
                </div>
              </div>
            )}

            <div className="max-h-56 overflow-y-auto p-2">
              {filteredOptions.map((option) => {
                const active = String(option.value) === String(value);

                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleSelect(option.value)}
                    className={`w-full rounded-xl px-3 py-2 text-left transition ${
                      active
                        ? "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 dark:hover:bg-slate-700 dark:bg-slate-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-normal">
                          {option.label}
                        </p>

                        {option.subLabel && (
                          <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                            {option.subLabel}
                          </p>
                        )}
                      </div>

                      {active && (
                        <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}

              {filteredOptions.length === 0 && (
                <div className="px-3 py-5 text-center text-sm text-slate-500 dark:text-slate-400">
                  No option found
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function Pagination({ page, totalPages, totalRecords, setPage }) {
  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 dark:border-slate-800 p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Total Records: {totalRecords}
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
          className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 dark:hover:bg-slate-700 dark:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Prev
        </button>

        <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
          Page {page} of {totalPages}
        </span>

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => setPage((prev) => Math.min(prev + 1, totalPages))}
          className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 dark:hover:bg-slate-700 dark:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

function SubscriptionStatsModal({
  type,
  plans,
  subscriptions,
  payments,
  search,
  setSearch,
  onClose,
}) {
  const [companyFilter, setCompanyFilter] = useState("all");
  const [historyFilter, setHistoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const companyOptions = [
    ...new Map(
      subscriptions.map((item) => [
        String(item.company_id),
        item.company_name || "Unnamed company",
      ]),
    ),
  ];

  const filteredSubscriptions = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    const rows = subscriptions.filter((item) => {
      const isCurrent = Number(item.is_current) === 1;
      if (companyFilter !== "all" && String(item.company_id) !== companyFilter)
        return false;
      if (historyFilter === "current" && !isCurrent) return false;
      if (historyFilter === "history" && isCurrent) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;

      if (type === "active") {
        return isCurrent;
      }

      if (type === "free") {
        return (
          isCurrent && Number(item.is_default) === 1 && isFreeSubscription(item)
        );
      }

      return true;
    });

    if (!keyword) {
      return rows;
    }

    return rows.filter((item) =>
      `${item.company_name || ""} ${item.company_email || ""} ${
        item.plan_name || ""
      } ${item.status || ""} ${item.display_status || ""} ${formatPlanDuration(
        item,
      )}`
        .toLowerCase()
        .includes(keyword),
    );
  }, [subscriptions, search, type, companyFilter, historyFilter, statusFilter]);

  const allPaidPayments = getPaidPayments(payments);
  const filteredPayments = allPaidPayments
    .filter(
      (item) =>
        companyFilter === "all" || String(item.company_id) === companyFilter,
    )
    .filter((item) => {
      const keyword = search.trim().toLowerCase();

      if (!keyword) {
        return true;
      }

      return `${item.company_name || ""} ${
        item.plan_name || ""
      } ${item.payment_status || ""}`
        .toLowerCase()
        .includes(keyword);
    });

  const {
    totalSubscriptions,
    activeSubscriptions,
    freeSubscriptions,
    inactiveSubscriptions,
  } = getSubscriptionSummary(subscriptions);

  const revenueTotal = sumPaymentAmounts(filteredPayments);
  const allTimeRevenue = sumPaymentAmounts(allPaidPayments);
  const invalidPaidAmounts = allPaidPayments.filter(
    (item) => getPaymentPaise(item.amount) === null,
  ).length;
  const revenueCompanies = [
    ...new Map(
      payments.map((item) => [
        String(item.company_id),
        item.company_name || "Unnamed company",
      ]),
    ),
  ];

  const paidCompanies = new Set(
    filteredPayments.map((item) => item.company_id || item.company_name),
  ).size;

  const isRevenue = type === "revenue";

  const configMap = {
    total: {
      title: "Company Subscription History",
      subtitle:
        "Company-wise assignments and history. The overview card counts plan definitions.",
      icon: <Building2 size={22} />,
      color: "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300",
    },
    active: {
      title: "Current Company Subscriptions",
      subtitle: "Currently active company subscriptions.",
      icon: <CheckCircle2 size={22} />,
      color: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700",
    },
    free: {
      title: "Companies on Default Free Plans",
      subtitle: "Companies currently using a free subscription.",
      icon: <CalendarClock size={22} />,
      color: "bg-amber-50 dark:bg-amber-950/40 text-amber-700",
    },
    revenue: {
      title: "Paid Revenue",
      subtitle: "Subscription payment revenue records.",
      icon: <IndianRupee size={22} />,
      color: "bg-purple-50 dark:bg-purple-950/40 text-purple-700",
    },
  };

  const config = configMap[type];

  return createPortal(
    <div className="fixed inset-0 z-[60000] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${config.color}`}
            >
              {config.icon}
            </div>

            <div>
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                {config.title}
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {config.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-600 shadow-sm transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <div className="overflow-auto p-5">
          {isRevenue ? (
            <div className="space-y-5">
              <ModalStatsGrid>
                <ModalStatCard
                  title="Paid Revenue"
                  value={`₹ ${allTimeRevenue.toFixed(2)}`}
                  icon={<IndianRupee size={18} />}
                  className="bg-purple-50 dark:bg-purple-950/40 text-purple-700"
                />
                <ModalStatCard
                  title="Paid Payments (All)"
                  value={allPaidPayments.length}
                  icon={<CreditCard size={18} />}
                  className="bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                />
                <ModalStatCard
                  title="Companies (Filtered)"
                  value={paidCompanies}
                  icon={<Building2 size={18} />}
                  className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700"
                />
                <ModalStatCard
                  title="Filtered Amount"
                  value={`₹ ${revenueTotal.toFixed(2)}`}
                  icon={<Activity size={18} />}
                  className="bg-amber-50 dark:bg-amber-950/40 text-amber-700"
                />
              </ModalStatsGrid>

              <div className="grid gap-3 sm:grid-cols-2">
                <SearchBox value={search} setValue={setSearch} />
                <CustomSelect
                  value={companyFilter}
                  onChange={setCompanyFilter}
                  searchable
                  placeholder="All companies"
                  options={[
                    { value: "all", label: "All companies" },
                    ...revenueCompanies.map(([id, name]) => ({
                      value: id,
                      label: name,
                    })),
                  ]}
                />
              </div>
              <p className="text-sm text-slate-500">
                {filteredPayments.length} paid payment records shown. Paid
                Revenue is the all-time total; Filtered Amount follows search
                and company selection.
              </p>
              {invalidPaidAmounts > 0 && (
                <p role="alert" className="text-sm text-red-600">
                  {invalidPaidAmounts} paid records have missing or invalid
                  amounts. Total excludes these amounts; verify payment data.
                </p>
              )}

              <RevenueModalTable
                filteredPayments={filteredPayments}
                revenueTotal={revenueTotal}
              />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
                <p className="font-semibold">
                  {filteredSubscriptions.length} subscription records across{" "}
                  {
                    new Set(
                      filteredSubscriptions.map((item) => item.company_id),
                    ).size
                  }{" "}
                  companies
                </p>
                <p className="mt-1 text-slate-500">
                  Plan catalogue: {plans.length} plans. History can contain
                  multiple assignments per company.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <SearchBox value={search} setValue={setSearch} />
                <CustomSelect
                  value={companyFilter}
                  onChange={setCompanyFilter}
                  searchable
                  placeholder="All companies"
                  options={[
                    { value: "all", label: "All companies" },
                    ...companyOptions.map(([id, name]) => ({
                      value: id,
                      label: name,
                    })),
                  ]}
                />
                <CustomSelect
                  value={historyFilter}
                  onChange={setHistoryFilter}
                  placeholder="Current and history"
                  options={[
                    { value: "all", label: "Current and history" },
                    { value: "current", label: "Current plans" },
                    { value: "history", label: "Other assignments" },
                  ]}
                />
                <CustomSelect
                  value={statusFilter}
                  onChange={setStatusFilter}
                  placeholder="All statuses"
                  options={[
                    { value: "all", label: "All statuses" },
                    ...[
                      ...new Set(
                        subscriptions
                          .map((item) => item.status)
                          .filter(Boolean),
                      ),
                    ].map((status) => ({
                      value: status,
                      label: status
                        .replaceAll("_", " ")
                        .replace(/\b\w/g, (letter) => letter.toUpperCase()),
                    })),
                  ]}
                />
              </div>
              <SubscriptionModalTable subscriptions={filteredSubscriptions} />
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SearchBox({ value, setValue }) {
  return (
    <div className="relative">
      <Search
        size={17}
        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
      />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search details..."
        className="subscription-input !pl-10"
      />
    </div>
  );
}

function ModalStatsGrid({ children }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {children}
    </div>
  );
}

function ModalStatCard({ title, value, icon, className }) {
  return (
    <div
      className={`min-h-[84px] rounded-xl border border-slate-200 dark:border-slate-800 p-4 ${className}`}
    >
      <div className="flex h-full items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{title}</p>
          <h3 className="mt-1 break-words text-xl font-semibold">{value}</h3>
        </div>
        <div className="shrink-0 rounded-xl bg-white dark:bg-slate-900/70 p-2.5">
          {icon}
        </div>
      </div>
    </div>
  );
}

function RevenueModalTable({ filteredPayments, revenueTotal }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-[900px] table-auto text-left text-sm [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap [&_td]:align-middle">
          <thead className="bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
            <tr>
              <TableHead title="Company" />
              <TableHead title="Plan" />
              <TableHead title="Amount" />
              <TableHead title="Status" />
              <TableHead title="Date" />
            </tr>
          </thead>

          <tbody>
            {filteredPayments.map((payment) => (
              <tr
                key={payment.id}
                className="border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 dark:hover:bg-slate-700 dark:bg-slate-800"
              >
                <td className="p-4 font-semibold text-slate-900 dark:text-white">
                  {payment.company_name || "-"}
                </td>
                <td className="p-4 font-semibold text-slate-600 dark:text-slate-300">
                  {payment.plan_name || "-"}
                </td>
                <td className="p-4 font-semibold text-slate-900 dark:text-white">
                  {getPaymentPaise(payment.amount) === null
                    ? "Invalid amount"
                    : `₹ ${(getPaymentPaise(payment.amount) / 100).toFixed(2)}`}
                </td>
                <td className="p-4">
                  <StatusBadge status={payment.payment_status} />
                </td>
                <td className="p-4 font-semibold text-slate-600 dark:text-slate-300">
                  {formatDate(payment.payment_date)}
                </td>
              </tr>
            ))}

            {filteredPayments.length === 0 && (
              <tr>
                <td
                  colSpan="5"
                  className="p-8 text-center text-slate-500 dark:text-slate-400"
                >
                  No paid revenue records found.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t border-slate-200 dark:border-slate-700">
            <tr>
              <td colSpan={2} className="p-4 font-semibold">
                Filtered paid total
              </td>
              <td colSpan={3} className="p-4 font-semibold">
                ₹ {revenueTotal.toFixed(2)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function SubscriptionModalTable({ subscriptions }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
      <table className="w-full min-w-[1100px] table-auto text-left text-sm [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap">
        <thead className="bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
          <tr>
            {[
              "Company",
              "Plan",
              "Type",
              "Assigned On",
              "Valid Till",
              "Status",
            ].map((label) => (
              <th key={label} className="p-4 font-semibold">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {subscriptions.map((item) => {
            const kind = item.subscription_kind;
            const typeLabel =
              {
                branch_addon: "Branch Add-on",
                duration_only: "Duration",
                complete: "Complete",
              }[kind] || "—";
            const status = item.display_status || item.status || "Unknown";
            const tone = /cancel|expired|failed/i.test(status)
              ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
              : /current|^active$/i.test(status)
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : /payment|upcoming|trial/i.test(status)
                  ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
            return (
              <tr
                key={item.id}
                className="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
              >
                <td className="p-4">
                  <p className="font-semibold">{item.company_name || "—"}</p>
                  <p className="mt-1 text-slate-500">
                    {item.company_email || "—"}
                  </p>
                </td>
                <td className="p-4">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{item.plan_name || "—"}</span>
                    {Number(item.is_default) === 1 && (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">
                        Default
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-500">
                    {formatPlanDuration(item)}
                  </p>
                </td>
                <td className="p-4">{typeLabel}</td>
                <td className="p-4">{formatDate(item.start_date)}</td>
                <td className="p-4">
                  {kind === "branch_addon"
                    ? "No time expiry"
                    : getValidTillDate(item)}
                </td>
                <td className="p-4">
                  <span
                    className={`inline-flex rounded-full px-3 py-1 font-semibold capitalize ${tone}`}
                  >
                    {status}
                  </span>
                </td>
              </tr>
            );
          })}
          {subscriptions.length === 0 && (
            <tr>
              <td colSpan={6} className="p-8 text-center text-slate-500">
                No matching subscription records found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function FormHeader({ icon, title, subtitle }) {
  return (
    <div className="mb-5">
      <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-900 dark:text-white">
        {icon}
        {title}
      </h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        {subtitle}
      </p>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </label>
      {children}
    </div>
  );
}

function Input({
  label,
  name,
  value,
  onChange,
  type = "text",
  placeholder,
  disabled = false,
  min,
  step,
}) {
  return (
    <Field label={label}>
      <input
        type={type}
        name={name}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        min={min}
        step={step}
        className="subscription-input disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-slate-800"
      />
    </Field>
  );
}

// Compact clickable summaries, with the same layout as other modules.
function StatCard({
  icon,
  title,
  value,
  color,
  onClick,
  badge = 0,
  badgeLabel,
}) {
  const tones = {
    "Total Subscription Plans":
      "border-blue-200 from-blue-50 dark:border-blue-900/50 dark:from-blue-950/30",
    "Active Plans":
      "border-emerald-200 from-emerald-50 dark:border-emerald-900/50 dark:from-emerald-950/30",
    "Default Free Plans":
      "border-amber-200 from-amber-50 dark:border-amber-900/50 dark:from-amber-950/30",
    "Paid Revenue":
      "border-purple-200 from-purple-50 dark:border-purple-900/50 dark:from-purple-950/30",
  };

  return (
    <button
      type="button"
      onClick={onClick}
      title={
        Number(badge) > 0 && badgeLabel ? badgeLabel : "Click to view details"
      }
      className={`flex min-w-0 items-center gap-3 rounded-2xl border bg-gradient-to-br to-white p-4 text-left shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:to-slate-900 ${
        tones[title] || "border-slate-200 from-slate-50 dark:border-slate-800"
      }`}
    >
      <span className="relative shrink-0">
        <span className={`flex rounded-xl p-3 ${color}`}>{icon}</span>
        {Number(badge) > 0 && (
          <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-sm text-white">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </span>
      <span className="min-w-0">
        <span className="block text-sm text-slate-500 dark:text-slate-400">
          {title}
        </span>
        <span className="mt-1 block break-words text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
          {value}
        </span>
      </span>
    </button>
  );
}

function TableHead({ title }) {
  return (
    <th className="px-3 py-3 text-left text-sm font-semibold ">{title}</th>
  );
}

function StatusBadge({ status }) {
  const value = String(status || "-").toLowerCase();

  const styles = {
    current:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300",

    previous:
      "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",

    active:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300",

    trial:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300",

    expired:
      "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300",

    cancelled:
      "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",

    inactive:
      "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",

    paid: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300",

    pending:
      "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/50 dark:bg-orange-950/40 dark:text-orange-300",

    pending_payment:
      "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/50 dark:bg-orange-950/40 dark:text-orange-300",

    generated:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300",

    approved:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300",

    rejected:
      "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300",
  };

  return (
    <span
      className={`inline-flex max-w-full items-center justify-center rounded-full border px-2.5 py-1 text-center text-sm font-medium capitalize shadow-sm ${
        styles[value] ||
        "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
      }`}
    >
      {value.replaceAll("_", " ")}
    </span>
  );
}

export default Subscriptions;
