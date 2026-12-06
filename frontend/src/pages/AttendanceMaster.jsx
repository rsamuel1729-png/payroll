import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import API from "../api";
import { useAuth } from "../auth/AuthContext";
import MasterTable from "../components/common/MasterTable";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

const normalizeRole = (role) => String(role || "").replace(/\s+/g, "").toLowerCase();
const formatDateTime = (value) => (value ? new Date(value).toLocaleString() : "-");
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
  const selectedCount = selectedValues.length;
  const totalCount = options.length;
  const summary =
    selectedCount === 0
      ? placeholder
      : selectedCount === 1 && showSingleLabel
      ? getOptionLabel(options.find((opt) => String(getOptionKey(opt)) === String(selectedValues[0])) || {})
      : `${selectedCount} selected`;

  return (
    <div className="relative">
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
  const [leaveAllocations, setLeaveAllocations] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [statusDrafts, setStatusDrafts] = useState({});
  const [savingAttendanceId, setSavingAttendanceId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [openStatusFilter, setOpenStatusFilter] = useState(false);
  const [filters, setFilters] = useState({
    companyId: selectedCompanyId || "",
    status: [],
    departmentId: "",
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
        const [departmentRes, allocationRes, holidayRes] = await Promise.all([
          API.get("/departments", { params: { companyId: effectiveCompanyId } }),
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
        dateFrom: nextFilters.dateFrom || undefined,
        dateTo: nextFilters.dateTo || undefined,
      });

      const res = await API.get("/attendances", { params });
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
    <div className="h-full flex flex-col px-6 gap-4">
      <div className="bg-white border border-gray-200 rounded-lg p-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          {isSuperAdmin && (
            <div className="lg:col-span-2">
              <label className="block text-sm font-semibold text-slate-700 mb-2">Company</label>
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

          <div className={isSuperAdmin ? "lg:col-span-3" : "lg:col-span-5"}>
            <FilterDropdown
              label="Status"
              isOpen={openStatusFilter}
              onToggleOpen={() => setOpenStatusFilter((prev) => !prev)}
              options={statusOptions}
              selectedValues={filters.status}
              onToggleValue={(value) =>
                setFilters((prev) => ({
                  ...prev,
                  status: toggleValue(prev.status, value),
                }))
              }
              getOptionKey={(option) => option}
              getOptionLabel={(option) => option}
              placeholder="Select Status"
              maxHeightClass="max-h-56"
              renderTop={
                statusOptions.length > 0 ? (
                  <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                      checked={filters.status.length === statusOptions.length}
                      onChange={() =>
                        setFilters((prev) => ({
                          ...prev,
                          status:
                            prev.status.length === statusOptions.length
                              ? []
                              : [...statusOptions],
                        }))
                      }
                    />
                    <span>Select All Statuses</span>
                  </label>
                ) : null
              }
            />
          </div>
          <Input
            label="Date From"
            type="date"
            value={filters.dateFrom}
            onChange={(e) => setFilters((p) => ({ ...p, dateFrom: e.target.value }))}
          />

          <Input
            label="Date To"
            type="date"
            value={filters.dateTo}
            onChange={(e) => setFilters((p) => ({ ...p, dateTo: e.target.value }))}
          />

          <div>
            <label className="block font-medium text-gray-700 mb-2">Department</label>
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

          <Input
            label="Staff Search"
            value={filters.q}
            onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value }))}
            placeholder="Staff no / name"
          />
        </div>

        <div className="flex justify-between items-center mt-4 gap-3">
          <div className="text-xs text-slate-600">
            Total Records: <span className="font-semibold">{filteredAttendances.length}</span>
          </div>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={resetFilters}>
              Reset
            </Button>
            <Button onClick={() => fetchAttendance(filters)}>Apply Filters</Button>
          </div>
        </div>

        {Object.keys(statusSummary).length > 0 && (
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

      <MasterTable
        columns={[
          "Date",
          "Staff No",
          "Staff Name",
          "Forenoon",
          "Afternoon",
          "First Check-In",
          "Last Check-Out",
          "Working Hrs",
          "Late",
          "Early Exit",
          ...(canEditStatus ? ["Action"] : []),
        ]}
        loading={loading}
      >
        {filteredAttendances.map((row) => {
          const draft = statusDrafts[row.attendanceId] || {};
          const forenoonStatus = draft.forenoonStatus ?? row.forenoonStatus ?? "";
          const afternoonStatus = draft.afternoonStatus ?? row.afternoonStatus ?? "";
          const fullName = [
            row.employee?.firstName || "",
            row.employee?.middleName || "",
            row.employee?.lastName || "",
          ]
            .join(" ")
            .trim();

          return (
            <tr key={row.attendanceId} className="border-t hover:bg-gray-50">
              <td className="py-3 px-4">{row.attendanceDate || "-"}</td>
              <td className="py-3 px-4">{row.employee?.staffNumber || "-"}</td>
              <td className="py-3 px-4">{fullName || "-"}</td>
              <td className="py-3 px-4">
                {canEditStatus ? (
                  <select
                    value={forenoonStatus}
                    onChange={(e) =>
                      setStatusDrafts((prev) => ({
                        ...prev,
                        [row.attendanceId]: {
                          ...prev[row.attendanceId],
                          forenoonStatus: e.target.value,
                        },
                      }))
                    }
                    className="w-full min-w-24 border border-gray-300 rounded px-2 py-1 text-sm"
                    aria-label={`Forenoon status for ${fullName}`}
                  >
                    {getStatusOptionsForDate(row.staffId, row.attendanceDate, forenoonStatus).map((opt) => (
                      <option key={`fn-${row.attendanceId}-${opt.value}`} value={opt.value} disabled={Boolean(opt.disabled)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  formatHalfStatusLabel(row.forenoonStatus) || "-"
                )}
              </td>
              <td className="py-3 px-4">
                {canEditStatus ? (
                  <select
                    value={afternoonStatus}
                    onChange={(e) =>
                      setStatusDrafts((prev) => ({
                        ...prev,
                        [row.attendanceId]: {
                          ...prev[row.attendanceId],
                          afternoonStatus: e.target.value,
                        },
                      }))
                    }
                    className="w-full min-w-24 border border-gray-300 rounded px-2 py-1 text-sm"
                    aria-label={`Afternoon status for ${fullName}`}
                  >
                    {getStatusOptionsForDate(row.staffId, row.attendanceDate, afternoonStatus).map((opt) => (
                      <option key={`an-${row.attendanceId}-${opt.value}`} value={opt.value} disabled={Boolean(opt.disabled)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  formatHalfStatusLabel(row.afternoonStatus) || "-"
                )}
              </td>
              <td className="py-3 px-4">{formatDateTime(row.firstCheckIn)}</td>
              <td className="py-3 px-4">{formatDateTime(row.lastCheckOut)}</td>
              <td className="py-3 px-4">{row.workingHours ?? "-"}</td>
              <td className="py-3 px-4">{row.isLate ? "Yes" : "No"}</td>
              <td className="py-3 px-4">{row.isEarlyExit ? "Yes" : "No"}</td>
              {canEditStatus && (
                <td className="py-3 px-4">
                  <Button
                    type="button"
                    onClick={() => saveAttendanceStatus(row)}
                    disabled={
                      savingAttendanceId === row.attendanceId ||
                      (forenoonStatus === String(row.forenoonStatus || "").trim() &&
                        afternoonStatus === String(row.afternoonStatus || "").trim())
                    }
                  >
                    {savingAttendanceId === row.attendanceId ? "Saving..." : "Save"}
                  </Button>
                </td>
              )}
            </tr>
          );
        })}
      </MasterTable>
    </div>
  );
}
