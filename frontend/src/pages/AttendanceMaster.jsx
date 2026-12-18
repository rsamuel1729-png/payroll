import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "react-toastify";
import API from "../api";
import { useAuth } from "../auth/AuthContext";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";
import useClickOutside from "../hooks/useClickOutside";

const normalizeRole = (role) => String(role || "").replace(/\s+/g, "").toLowerCase();
const formatTime = (value) => (value ? new Date(value).toLocaleTimeString() : "-");
const getAttendanceStatusCategory = (status) => {
  const value = String(status || "").trim();
  const normalized = value.toLowerCase();

  if (["absent", "absent-full"].includes(normalized)) return "Absent";
  if (normalized === "absent-half") return "Half-Day";
  if (normalized === "present") return "Present";
  if (normalized === "half-day" || normalized.startsWith("half-day-")) return "Half-Day";

  return value;
};
const formatAttendanceStatusLabel = (status) => {
  const value = String(status || "").trim();
  const normalized = value.toLowerCase();

  const category = getAttendanceStatusCategory(value);
  if (normalized === "half-day-fn") return "Half-Day FN";
  if (normalized === "half-day-an") return "Half-Day AN";
  if (["Absent", "Present", "Half-Day"].includes(category)) return category;

  const permissionMatch = value.match(/^permission-(\d+(?:\.\d+)?)$/i);
  if (permissionMatch) {
    const hours = Number(permissionMatch[1]);
    return `Permission – ${hours} ${hours === 1 ? "hour" : "hours"}`;
  }

  if (normalized === "leave-permission-insufficient") {
    return "Leave – Permission Insufficient";
  }
  if (/^leave\s*-\s*/i.test(value)) {
    return value.replace(/^leave\s*-\s*/i, "Leave – ");
  }

  return value;
};
const formatHalfStatusLabel = (status) => {
  const value = String(status || "").trim();
  const normalized = value.toLowerCase();
  if (normalized === "present") return "P";
  if (normalized === "absent" || normalized === "absent-full") return "A";
  if (normalized === "holiday") return "H";
  if (normalized === "week off") return "WO";
  const permissionMatch = value.match(/^permission-(\d+(?:\.\d+)?)$/i);
  if (permissionMatch) return `PER ${permissionMatch[1]}`;
  if (/^leave\s*-\s*/i.test(value)) return `L-${value.replace(/^leave\s*-\s*/i, "")}`;
  return value;
};

const toggleValue = (values, value) => {
  const key = String(value);
  return values.includes(key) ? values.filter((v) => v !== key) : [...values, key];
};
const buildQueryParams = (params) => {
  const search = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value
        .map((v) => String(v))
        .filter((v) => v !== "")
        .forEach((v) => search.append(key, v));
      return;
    }
    const text = String(value).trim();
    if (!text) return;
    search.append(key, text);
  });
  return search;
};

const FilterDropdown = ({
  label,
  isOpen,
  onToggleOpen,
  options,
  selectedValues,
  onToggleValue,
  getOptionKey,
  getOptionLabel,
  maxHeightClass = "max-h-48",
  placeholder = "Select",
  showSingleLabel = true,
  renderTop = null,
}) => {
  const dropdownRef = useRef(null);
  useClickOutside(dropdownRef, isOpen, onToggleOpen);
  const selectedCount = selectedValues.length;
  const totalCount = options.length;
  const summary =
    selectedCount === 0
      ? placeholder
      : selectedCount === 1 && showSingleLabel
      ? getOptionLabel(options.find((opt) => String(getOptionKey(opt)) === String(selectedValues[0])) || {})
      : `${selectedCount} selected`;

  return (
    <div ref={dropdownRef} className="relative">
      <label className="block text-sm font-semibold text-slate-700 mb-2">{label}</label>
      <button
        type="button"
        onClick={onToggleOpen}
        className="w-full flex items-center justify-between border-2 border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 bg-white"
      >
        <span>{summary}</span>
        <span className="text-slate-400">{isOpen ? "▲" : "▼"}</span>
      </button>
      {isOpen && (
        <div className={`absolute z-20 mt-2 w-full rounded-lg border border-slate-200 bg-white shadow-lg ${maxHeightClass} overflow-y-auto p-3`}>
          {renderTop}
          {options.length === 0 && (
            <div className="text-sm text-slate-500">No options</div>
          )}
          {options.map((option) => {
            const key = getOptionKey(option);
            const labelText = getOptionLabel(option);
            const checked = selectedValues.includes(String(key));
            return (
              <label key={key} className="flex items-center gap-2 text-sm text-slate-700 py-1">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                  checked={checked}
                  onChange={() => onToggleValue(String(key))}
                />
                <span>{labelText}</span>
              </label>
            );
          })}
          {options.length > 0 && (
            <div className="mt-2 text-xs text-slate-500">
              {selectedCount === 0 ? `${totalCount} options` : `${selectedCount} of ${totalCount} selected`}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default function AttendanceMaster({ userRole, selectedCompanyId }) {
  const { user } = useAuth();
  const isSuperAdmin = normalizeRole(userRole || user?.role) === "superadmin";
  const isAdmin = normalizeRole(userRole || user?.role) === "admin";
  const canEditStatus = isSuperAdmin || isAdmin;

  const [attendances, setAttendances] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [leaveAllocations, setLeaveAllocations] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [statusDrafts, setStatusDrafts] = useState({});
  const [isEditingAttendance, setIsEditingAttendance] = useState(false);
  const canEditGrid = canEditStatus && isEditingAttendance;
  const [savingAttendanceId, setSavingAttendanceId] = useState(null);
  const [gridRange, setGridRange] = useState({});
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(5);
  const [loading, setLoading] = useState(false);
  const [openStatusFilter, setOpenStatusFilter] = useState(false);
  const [displayMode, setDisplayMode] = useState("status");
  const [filters, setFilters] = useState({
    companyId: selectedCompanyId || "",
    status: [],
    departmentId: "",
    designationId: "",
    dateFrom: "",
    dateTo: "",
    q: "",
  });

  const statusOptions = [
    "Present",
    "Absent",
    "Half-Day",
    "Late",
    "Early Exit",
    "Leave",
    "Holiday",
    "Week Off",
    "Permission",
  ];

  const effectiveCompanyId = isSuperAdmin
    ? (filters.companyId || selectedCompanyId || "")
    : (selectedCompanyId || user?.companyId || user?.company?.companyId || "");

  useEffect(() => {
    setFilters((prev) => ({
      ...prev,
      companyId: selectedCompanyId || prev.companyId || "",
    }));
  }, [selectedCompanyId]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    const loadCompanies = async () => {
      try {
        const res = await API.get("/companies");
        setCompanies(res.data || []);
      } catch (err) {
        console.error("Error loading companies:", err);
      }
    };
    loadCompanies();
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!effectiveCompanyId) {
      setDepartments([]);
      setLeaveAllocations([]);
      setHolidays([]);
      return;
    }

    const loadStatusDependencies = async () => {
      try {
        const [departmentRes, designationRes, allocationRes, holidayRes] = await Promise.all([
          API.get("/departments", { params: { companyId: effectiveCompanyId } }),
          API.get("/designations", { params: { companyId: effectiveCompanyId } }),
          API.get("/leaveAllocations", { params: { companyId: effectiveCompanyId, status: "Active" } }),
          API.get("/holidays", { params: { companyId: effectiveCompanyId } }),
        ]);

        const activeDepartments = (departmentRes.data || []).filter(
          (department) => String(department.status || "Active").toLowerCase() === "active"
        );
        const activeAllocations = (allocationRes.data || []).filter(
          (allocation) => String(allocation.status || "").toLowerCase() === "active"
        );
        const activeHolidays = (holidayRes.data || []).filter(
          (h) => String(h.status || "Active").toLowerCase() === "active"
        );

        setDepartments(activeDepartments);
        setDesignations((designationRes.data || []).filter(
          (designation) => String(designation.status || "Active").toLowerCase() === "active"
        ));
        setLeaveAllocations(activeAllocations);
        setHolidays(activeHolidays);
      } catch (err) {
        console.error("Error loading attendance filters:", err);
      }
    };

    loadStatusDependencies();
  }, [effectiveCompanyId]);

  useEffect(() => {
    setFilters((prev) => (prev.departmentId ? { ...prev, departmentId: "" } : prev));
  }, [effectiveCompanyId]);

  const fetchAttendance = useCallback(async (nextFilters = filters) => {
    if (!effectiveCompanyId) {
      setAttendances([]);
      return;
    }

    setLoading(true);
    try {
      const params = buildQueryParams({
        companyId: effectiveCompanyId,
        status: nextFilters.status,
        departmentId: nextFilters.departmentId || undefined,
        designationId: nextFilters.designationId || undefined,
        dateFrom: nextFilters.dateFrom || undefined,
        dateTo: nextFilters.dateTo || undefined,
      });

      const res = await API.get("/attendances", { params });
      setGridRange({ from: nextFilters.dateFrom, to: nextFilters.dateTo });
      setAttendances(res.data || []);
    } catch (err) {
      console.error("Error fetching attendance:", err);
      toast.error(err.response?.data?.error || "Could not load attendance");
    } finally {
      setLoading(false);
    }
  }, [effectiveCompanyId, filters]);

  useEffect(() => {
    const next = {};
    attendances.forEach((row) => {
      next[row.attendanceId] = {
        forenoonStatus: row.forenoonStatus || "",
        afternoonStatus: row.afternoonStatus || "",
      };
    });
    setStatusDrafts(next);
  }, [attendances]);

  const resetFilters = () => {
    setFilters((prev) => ({
      companyId: prev.companyId || selectedCompanyId || "",
      status: [],
      departmentId: "",
      designationId: "",
      dateFrom: "",
      dateTo: "",
      q: "",
    }));
  };

  const filteredAttendances = useMemo(() => {
    const query = filters.q.trim().toLowerCase();
    if (!query) return attendances;

    return attendances.filter((row) => {
      const employee = row.employee || {};
      const name = [employee.firstName, employee.middleName, employee.lastName]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const staffNumber = String(employee.staffNumber || employee.staffId || "").toLowerCase();

      return name.includes(query) || staffNumber.includes(query);
    });
  }, [attendances, filters.q]);

  const { dates, staffRows } = useMemo(() => {
    const byStaff = new Map();
    const recordDates = new Set();

    for (const row of filteredAttendances) {
      const { staffId, attendanceDate } = row;
      recordDates.add(attendanceDate);
      if (!byStaff.has(staffId)) {
        byStaff.set(staffId, { employee: row.employee, byDate: new Map() });
      }
      const { byDate } = byStaff.get(staffId);
      if (!byDate.has(attendanceDate)) byDate.set(attendanceDate, row);
    }

    const dates = [...recordDates].sort();
    const from = gridRange.from || dates[0];
    const to = gridRange.to || dates[dates.length - 1];
    if (from && to) {
      const day = new Date(from + "T00:00:00Z");
      const end = new Date(to + "T00:00:00Z");
      dates.length = 0;
      while (day <= end) {
        dates.push(day.toISOString().slice(0, 10));
        day.setUTCDate(day.getUTCDate() + 1);
      }
    }

    return { dates, staffRows: [...byStaff.entries()] };
  }, [filteredAttendances, gridRange]);

  const lastPage = Math.max(0, Math.ceil(staffRows.length / pageSize) - 1);
  const page = Math.min(pageIndex, lastPage);
  const pageStart = page * pageSize;
  const visibleStaff = staffRows.slice(pageStart, pageStart + pageSize);
  const dailyColumns = displayMode === "status"
    ? ["Forenoon", "Afternoon"]
    : ["Check-in", "Check-out"];

  const statusSummary = useMemo(() => {
    return filteredAttendances.reduce((acc, row) => {
      const splitLabel = [row.forenoonStatus, row.afternoonStatus].filter(Boolean).join(" / ");
      const key = formatAttendanceStatusLabel(splitLabel || "Unknown");
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
  }, [filteredAttendances]);

  const getStatusOptionsForDate = useCallback(
    (staffId, attendanceDate, currentStatus) => {
      const base = [
        { value: "Present", label: "P" },
        { value: "Absent", label: "A" },
        { value: "Permission-1", label: "PER 1" },
        { value: "Permission-1.5", label: "PER 1.5" },
        { value: "Permission-2", label: "PER 2" },
        { value: "Holiday", label: "H" },
        { value: "Week Off", label: "WO" },
      ];

      const employeeAllocations = leaveAllocations.filter((allocation) => {
        const effectiveFrom = String(allocation.effectiveFrom || "");
        const effectiveTo = String(allocation.effectiveTo || "");
        return (
          String(allocation.staffId) === String(staffId) &&
          (!effectiveFrom || effectiveFrom <= attendanceDate) &&
          (!effectiveTo || effectiveTo >= attendanceDate)
        );
      });

      const leaveOptions = employeeAllocations.map((allocation) => {
        const leaveName = String(
          allocation.leaveType?.name || allocation.leaveType?.leaveTypeName || ""
        ).trim();
        if (!leaveName) return null;
        const available = Number(
          (Number(allocation.carryForwardFromPrevious || 0) +
            Number(allocation.totalAccruedTillDate || 0) -
            Number(allocation.usedLeaves || 0)).toFixed(2)
        );
        const value = `Leave - ${leaveName}`;
        const isCurrent = String(currentStatus || "").trim().toLowerCase() === value.toLowerCase();
        return {
          value,
          label: available <= 0
            ? `${formatHalfStatusLabel(value)} · Maxed out 🔴`
            : `${formatHalfStatusLabel(value)} · ${available} day(s) left`,
          disabled: available <= 0 && !isCurrent,
        };
      }).filter(Boolean);

      const holidaysForDate = holidays.filter((holiday) => {
        const holidayDate = String(holiday.holidayDate || "");
        return Boolean(attendanceDate && holidayDate && holidayDate === attendanceDate);
      });

      if (holidaysForDate.length > 0) {
        const holidayNames = holidaysForDate
          .map((h) => String(h.description || "").trim())
          .filter(Boolean)
          .join(", ");
        const hasWeekOffHoliday = holidaysForDate.some(
          (h) => String(h.type || "").trim().toLowerCase() === "week off"
        );
        base.push({
          value: "Holiday",
          label: holidayNames ? `Holiday (${holidayNames})` : "Holiday",
        });
        if (hasWeekOffHoliday) {
          base.push({ value: "Week Off", label: "Week Off" });
        }
      }

      const options = [...base, ...leaveOptions];
      const currentValue = String(currentStatus || "").trim();
      if (currentValue && !options.some((option) => option.value === currentValue)) {
        options.push({
          value: currentValue,
          label: /^leave\s*-/i.test(currentValue)
            ? `${formatHalfStatusLabel(currentValue)} · No active allocation`
            : formatHalfStatusLabel(currentValue),
          disabled: /^leave\s*-/i.test(currentValue),
        });
      }

      return options;
    },
    [holidays, leaveAllocations]
  );

  const saveAttendanceStatus = async (row) => {
    if (!canEditStatus) return;
    const draft = statusDrafts[row.attendanceId] || {};
    const forenoonStatus = String(draft.forenoonStatus || "").trim();
    const afternoonStatus = String(draft.afternoonStatus || "").trim();
    if (!forenoonStatus || !afternoonStatus) {
      toast.error("Select both half-day statuses");
      return;
    }

    try {
      setSavingAttendanceId(row.attendanceId);
      await API.put(`/attendances/${row.attendanceId}`, {
        forenoonStatus,
        afternoonStatus,
        updatedBy: user?.userId ?? user?.id ?? null,
      });
      toast.success("Attendance status updated");
      try {
        const allocationRes = await API.get("/leaveAllocations", {
          params: { companyId: effectiveCompanyId, status: "Active" },
        });
        setLeaveAllocations(
          (allocationRes.data || []).filter(
            (allocation) => String(allocation.status || "").toLowerCase() === "active"
          )
        );
      } catch (allocationError) {
        console.error("Error refreshing leave balances:", allocationError);
      }
      await fetchAttendance();
    } catch (err) {
      const message = err.response?.data?.error || "Failed to update attendance status";
      toast.error(String(message));
    } finally {
      setSavingAttendanceId(null);
    }
  };

  return (
    <div className="h-full w-full min-w-0 flex flex-col px-3 gap-3">
      <div className="w-full min-w-0 bg-white border border-gray-200 rounded-lg p-4">
        {isSuperAdmin && (
          <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-sm font-semibold text-slate-700">Company</span>
            <div className="flex flex-wrap gap-3">
                {companies.map((company) => (
                  <label key={company.companyId} className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                      checked={String(filters.companyId) === String(company.companyId)}
                      onChange={() =>
                        setFilters((prev) => ({
                          ...prev,
                          companyId:
                            String(prev.companyId) === String(company.companyId)
                              ? ""
                              : String(company.companyId),
                        }))
                      }
                    />
                    <span>{company.companyName}</span>
                  </label>
                ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3 items-end">
          <Input
            label="From Date"
            type="date"
            value={filters.dateFrom}
            onChange={(e) => setFilters((p) => ({ ...p, dateFrom: e.target.value }))}
          />

          <Input
            label="To Date"
            type="date"
            value={filters.dateTo}
            onChange={(e) => setFilters((p) => ({ ...p, dateTo: e.target.value }))}
          />

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">Department</label>
            <select
              value={filters.departmentId}
              onChange={(e) => setFilters((p) => ({ ...p, departmentId: e.target.value }))}
              className="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
            >
              <option value="">All Departments</option>
              {departments.map((department) => (
                <option key={department.departmentId} value={department.departmentId}>
                  {department.departmentName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">Designation</label>
            <select
              value={filters.designationId}
              onChange={(e) => setFilters((p) => ({ ...p, designationId: e.target.value }))}
              className="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
            >
              <option value="">All Designations</option>
              {designations.map((designation) => (
                <option key={designation.designationId} value={designation.designationId}>
                  {designation.designationName}
                </option>
              ))}
            </select>
          </div>

          <Input
            label="Staff Search"
            value={filters.q}
            onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value }))}
            placeholder="Staff no / name"
          />

          <FilterDropdown
            label="Status"
            isOpen={openStatusFilter}
            onToggleOpen={() => setOpenStatusFilter((prev) => !prev)}
            options={statusOptions}
            selectedValues={filters.status}
            onToggleValue={(value) => setFilters((prev) => ({ ...prev, status: toggleValue(prev.status, value) }))}
            getOptionKey={(option) => option}
            getOptionLabel={(option) => option}
            placeholder="Select Status"
            maxHeightClass="max-h-56"
            renderTop={(
              <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                  checked={filters.status.length === statusOptions.length}
                  onChange={() => setFilters((prev) => ({
                    ...prev,
                    status: prev.status.length === statusOptions.length ? [] : [...statusOptions],
                  }))}
                />
                <span>Select All Statuses</span>
              </label>
            )}
          />
        </div>

        <div className="mt-4 border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-3">
          <fieldset className="flex flex-wrap items-center gap-4">
            <legend className="sr-only">Attendance details to display</legend>
            <span className="text-sm font-semibold text-slate-700">Display</span>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="attendance-display-mode" checked={displayMode === "status"} onChange={() => setDisplayMode("status")} />
              Forenoon / Afternoon Status
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="attendance-display-mode" checked={displayMode === "punches"} onChange={() => setDisplayMode("punches")} />
              Check-in / Check-out
            </label>
          </fieldset>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
            <span className="text-xs text-slate-600">Total Records: <strong>{filteredAttendances.length}</strong></span>
            <Button variant="secondary" onClick={resetFilters}>
              Reset
            </Button>
            <Button onClick={() => fetchAttendance(filters)}>Apply Filters</Button>
            {canEditStatus && displayMode === "status" && (
              <button
                type="button"
                aria-label="Edit attendance"
                aria-pressed={isEditingAttendance}
                title={isEditingAttendance ? "Done editing" : "Edit attendance"}
                className="inline-flex items-center justify-center rounded-lg bg-gray-500 px-4 py-2.5 text-white hover:bg-gray-600 focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2 aria-pressed:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={loading || !filteredAttendances.length || savingAttendanceId !== null}
                onClick={() => setIsEditingAttendance((editing) => !editing)}
              >
                <Pencil size={24} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {displayMode === "status" && Object.keys(statusSummary).length > 0 && (
          <div className="mt-3 text-xs text-slate-600">
            {Object.entries(statusSummary)
              .map(([status, count]) => `${status}: ${count}`)
              .join(" | ")}
          </div>
        )}
      </div>

      {!effectiveCompanyId && (
        <div className="border border-amber-200 bg-amber-50 text-amber-800 rounded-lg p-4 text-sm">
          {isSuperAdmin
            ? "Select a company to view attendance."
            : "Company scope not available for this user."}
        </div>
      )}

      <div className="w-full max-w-full min-w-0 rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="relative w-full max-w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-t-2xl" tabIndex={0} role="region" aria-label="Staff attendance grid">
          <table className="w-max min-w-full whitespace-nowrap text-left text-sm [--staff-no-width:7rem] [--staff-name-width:10rem]">
            <thead className="bg-gray-50 text-xs font-bold uppercase tracking-wider text-gray-500">
              <tr>
                <th scope="col" rowSpan={2} className="sticky left-0 z-30 w-[var(--staff-no-width)] min-w-[var(--staff-no-width)] max-w-[var(--staff-no-width)] bg-gray-50 px-4 py-3">Staff No</th>
                <th scope="col" rowSpan={2} className="sticky left-[var(--staff-no-width)] z-30 w-[var(--staff-name-width)] min-w-[var(--staff-name-width)] max-w-[var(--staff-name-width)] border-r border-gray-200 bg-gray-50 px-4 py-3">Staff Name</th>
                {dates.map((date) => (
                  <th key={date} scope="colgroup" colSpan={dailyColumns.length} className="border-l border-gray-200 px-4 py-2 text-center">
                    {date.split("-").reverse().join("-")}
                  </th>
                ))}
              </tr>
              <tr>
                {dates.map((date) => dailyColumns.map((column, index) => (
                  <th key={date + column} scope="col" className={`border-t border-gray-200 px-4 py-2 ${index === 0 ? "border-l" : ""}`}>
                    {column}
                  </th>
                )))}
              </tr>
            </thead>
            <tbody>
              {loading || !visibleStaff.length ? (
                <tr>
                  <td colSpan={2 + dates.length * dailyColumns.length} className="h-32 px-4 text-gray-500">
                    {loading ? "Loading..." : "No records found"}
                  </td>
                </tr>
              ) : visibleStaff.map(([staffId, { employee, byDate }]) => {
                const fullName = [employee?.firstName || "", employee?.middleName || "", employee?.lastName || ""]
                  .join(" ")
                  .trim();

                return (
                  <tr key={staffId} className="group border-t border-gray-100 hover:bg-gray-50">
                    <td className="sticky left-0 z-20 w-[var(--staff-no-width)] min-w-[var(--staff-no-width)] max-w-[var(--staff-no-width)] whitespace-normal bg-white px-4 py-3 [overflow-wrap:anywhere] group-hover:bg-gray-50">{employee?.staffNumber || "-"}</td>
                    <th scope="row" className="sticky left-[var(--staff-no-width)] z-20 w-[var(--staff-name-width)] min-w-[var(--staff-name-width)] max-w-[var(--staff-name-width)] whitespace-normal border-r border-gray-200 bg-white px-4 py-3 font-normal [overflow-wrap:anywhere] group-hover:bg-gray-50">{fullName || "-"}</th>
                    {dates.map((date) => {
                      const row = byDate.get(date);
                      if (!row) {
                        return dailyColumns.map((column, index) => (
                          <td key={date + column} className={`px-4 py-3 text-gray-400 ${index === dailyColumns.length - 1 ? "border-r border-gray-200" : ""}`}>-</td>
                        ));
                      }

                      if (displayMode === "punches") {
                        return (
                          <React.Fragment key={date}>
                            <td className="border-l border-gray-100 px-3 py-2">{formatTime(row.firstCheckIn)}</td>
                            <td className="border-r border-gray-200 px-3 py-2">{formatTime(row.lastCheckOut)}</td>
                          </React.Fragment>
                        );
                      }

                      const draft = (canEditGrid && statusDrafts[row.attendanceId]) || {};
                      const forenoonStatus = draft.forenoonStatus ?? row.forenoonStatus ?? "";
                      const afternoonStatus = draft.afternoonStatus ?? row.afternoonStatus ?? "";
                      const unchanged = forenoonStatus === String(row.forenoonStatus || "").trim() &&
                        afternoonStatus === String(row.afternoonStatus || "").trim();
                      const renderStatus = (half, value) => canEditGrid ? (
                        <select
                          value={value}
                          onChange={(e) => setStatusDrafts((prev) => ({
                            ...prev,
                            [row.attendanceId]: { ...prev[row.attendanceId], [half]: e.target.value },
                          }))}
                          className="w-24 border border-gray-300 rounded px-2 py-1 text-sm"
                          aria-label={`${half === "forenoonStatus" ? "Forenoon" : "Afternoon"} status for ${fullName} on ${date}`}
                        >
                          {getStatusOptionsForDate(row.staffId, row.attendanceDate, value).map((opt) => (
                            <option key={`${half}-${row.attendanceId}-${opt.value}`} value={opt.value} disabled={Boolean(opt.disabled)}>{opt.label}</option>
                          ))}
                        </select>
                      ) : formatHalfStatusLabel(value) || "-";

                      return (
                        <React.Fragment key={date}>
                          <td className="border-l border-gray-100 px-2 py-2">{renderStatus("forenoonStatus", forenoonStatus)}</td>
                          <td className="border-r border-gray-200 px-2 py-2">
                            {renderStatus("afternoonStatus", afternoonStatus)}
                            {canEditGrid && !unchanged && (
                              <button
                                type="button"
                                onClick={() => saveAttendanceStatus(row)}
                                disabled={savingAttendanceId === row.attendanceId}
                                className="ml-1 rounded bg-blue-600 px-2 py-1 text-xs text-white disabled:opacity-50"
                                aria-label={`Save attendance for ${fullName} on ${date}`}
                              >{savingAttendanceId === row.attendanceId ? "…" : "Save"}</button>
                            )}
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-gray-100 bg-gray-50 px-4 py-3">
            <label className="flex items-center gap-2 text-xs text-gray-500">
              Rows per page
              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPageIndex(0);
                }}
                className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-gray-700"
              >
                {[5, 10, 20, 50].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-3 text-xs text-gray-500">
              <span>{staffRows.length ? pageStart + 1 : 0}?{pageStart + visibleStaff.length} of {staffRows.length} staff</span>
              <Button variant="secondary" type="button" disabled={page === 0} onClick={() => setPageIndex(page - 1)}>
                Previous
              </Button>
              <Button variant="secondary" type="button" disabled={page === lastPage} onClick={() => setPageIndex(page + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
