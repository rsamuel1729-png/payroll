import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileBarChart, Upload } from 'lucide-react';
import Swal from 'sweetalert2';
import { toast } from 'react-toastify';
import API from '../api';
import { useAuth } from '../auth/AuthContext';

import Modal from '../components/ui/Modal';
import MasterHeader from '../components/common/MasterHeader';
import MasterTable from '../components/common/MasterTable';
import useClickOutside from '../hooks/useClickOutside';

const normalizeRole = (role) => String(role || '').replace(/\s+/g, '').toLowerCase();
const normalizeLookupKey = (value) => String(value || '').trim().toLowerCase();
const HIDDEN_ROLE_KEYS = new Set(['admin', 'superadmin']);
const getEmployeeUserNumber = (emp) =>
  normalizeLookupKey(emp?.staffNumber || emp?.user?.userNumber || emp?.userNumber || '');

const defaultFilters = {
  departmentIds: [],
  designationIds: [],
  employeeGradeIds: [],
  roleNames: [],
  experienceBands: [],
};

const defaultForm = {
  leavePolicyId: '',
  allocatedLeaves: 0,
  notes: '',
};

const employeeName = (emp) => [emp.firstName, emp.middleName, emp.lastName].filter(Boolean).join(' ') || `#${emp.staffId}`;
const getErrorMessage = (err, fallback) =>
  err?.response?.data?.error ||
  err?.response?.data?.message ||
  err?.message ||
  fallback;
const toDateOnly = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};
const isInRange = (dateOnly, startDate, endDate) =>
  Boolean(dateOnly && startDate && endDate && dateOnly >= startDate && dateOnly <= endDate);
const getExperienceYears = (dateOfJoining) => {
  const raw = String(dateOfJoining || '').trim();
  if (!raw) return null;
  const doj = new Date(raw);
  if (Number.isNaN(doj.getTime())) return null;
  const now = new Date();
  let years = now.getFullYear() - doj.getFullYear();
  const m = now.getMonth() - doj.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < doj.getDate())) years -= 1;
  return Math.max(0, years);
};
const matchesExperienceBand = (years, band) => {
  if (!band) return true;
  if (years === null) return false;
  if (band === 'lt1') return years < 1;
  if (band === '1to3') return years >= 1 && years <= 3;
  if (band === '3to5') return years >= 3 && years <= 5;
  if (band === '5plus') return years >= 5;
  return true;
};
const parseCsvLine = (line) => {
  const values = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values.map((v) => v.replace(/^"(.*)"$/, '$1').trim());
};
const parseCsvText = (text) => {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return headers.reduce((acc, key, idx) => {
      acc[key] = values[idx] ?? '';
      return acc;
    }, {});
  });
};
const csvValue = (value) => {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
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
        .filter((v) => v !== '')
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
  maxHeightClass = 'max-h-48',
  placeholder = 'Select',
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
        <span className="text-slate-400">{isOpen ? '▲' : '▼'}</span>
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

export default function LeaveAllocation({ userRole, selectedCompanyId }) {
  const { user } = useAuth();
  const isSuperAdmin = normalizeRole(userRole || user?.role) === 'superadmin';
  const currentUserId = user?.userId ?? user?.id ?? null;

  const [companyScope, setCompanyScope] = useState(selectedCompanyId || user?.companyId || '');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(defaultFilters);
  const [openCompanyFilter, setOpenCompanyFilter] = useState(false);
  const [openDepartmentFilter, setOpenDepartmentFilter] = useState(false);
  const [openRoleFilter, setOpenRoleFilter] = useState(false);
  const [openGradeFilter, setOpenGradeFilter] = useState(false);
  const [openDesignationFilter, setOpenDesignationFilter] = useState(false);
  const [openExperienceFilter, setOpenExperienceFilter] = useState(false);
  const [appliedFilters, setAppliedFilters] = useState(defaultFilters);

  const [companies, setCompanies] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [employeeGrades, setEmployeeGrades] = useState([]);
  const [leavePolicies, setLeavePolicies] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [roles, setRoles] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [users, setUsers] = useState([]);

  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState([]);
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [form, setForm] = useState(defaultForm);
  const [activeLeavePeriod, setActiveLeavePeriod] = useState(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef(null);

  const effectiveCompanyId = isSuperAdmin
    ? (companyScope || selectedCompanyId || '')
    : (selectedCompanyId || user?.companyId || user?.company?.companyId || '');

  const designationMap = useMemo(() => new Map((designations || []).map((d) => [String(d.designationId), d.designationName])), [designations]);
  const gradeMap = useMemo(() => new Map((employeeGrades || []).map((g) => [String(g.employeeGradeId), g.employeeGradeName])), [employeeGrades]);
  const roleNameById = useMemo(
    () => new Map((roles || []).map((r) => [String(r.roleId || ''), String(r.roleName || '')])),
    [roles]
  );
  const roleMap = useMemo(
    () => {
      const entries = [];
      (users || []).forEach((u) => {
        const roleName = String(u.role?.roleName || roleNameById.get(String(u.roleId || '')) || '').trim();
        if (!roleName) return;
        if (HIDDEN_ROLE_KEYS.has(normalizeRole(roleName))) return;
        const key = normalizeLookupKey(u.userNumber);
        if (!key) return;
        entries.push([key, roleName]);
      });
      return new Map(entries);
    },
    [users, roleNameById]
  );

  const getEmployeeRoleName = (emp) => {
    const directRole = String(emp?.user?.role?.roleName || roleNameById.get(String(emp?.user?.roleId || '')) || '').trim();
    if (directRole && !HIDDEN_ROLE_KEYS.has(normalizeRole(directRole))) return directRole;
    const fromMap = roleMap.get(getEmployeeUserNumber(emp)) || '';
    if (fromMap && !HIDDEN_ROLE_KEYS.has(normalizeRole(fromMap))) return fromMap;
    return '';
  };

  const loadCompanies = async () => {
    if (!isSuperAdmin) return;
    try {
      const res = await API.get('/companies');
      setCompanies(res.data || []);
    } catch (err) {
      console.error('Error fetching companies:', err);
      toast.error(getErrorMessage(err, 'Could not load companies'));
    }
  };

  const loadDesignations = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId } : {};
      const res = await API.get('/designations', { params });
      const rows = (res.data || []).filter((d) => !d.deletedAt && d.status === 'Active');
      setDesignations(rows);
    } catch (err) {
      console.error('Error fetching designations:', err);
      toast.error(getErrorMessage(err, 'Could not load designations'));
    }
  };
  const loadDepartments = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId } : {};
      const res = await API.get('/departments', { params });
      const rows = (res.data || []).filter((d) => !d.deletedAt && d.status === 'Active');
      setDepartments(rows);
    } catch (err) {
      console.error('Error fetching departments:', err);
      toast.error(getErrorMessage(err, 'Could not load departments'));
    }
  };

  const loadEmployeeGrades = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId } : {};
      const res = await API.get('/employeeGrades', { params });
      const rows = (res.data || []).filter((g) => g.status === 'Active');
      setEmployeeGrades(rows);
    } catch (err) {
      console.error('Error fetching employee grades:', err);
      toast.error(getErrorMessage(err, 'Could not load employee grades'));
    }
  };

  const loadLeavePolicies = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId, status: 'Active' } : { status: 'Active' };
      const res = await API.get('/leavePolicies', { params });
      setLeavePolicies(res.data || []);
    } catch (err) {
      console.error('Error fetching leave policies:', err);
      toast.error(getErrorMessage(err, 'Could not load leave policies'));
    }
  };

  const loadLeaveTypes = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId, status: 'Active' } : { status: 'Active' };
      const res = await API.get('/leaveTypes', { params });
      setLeaveTypes(res.data || []);
    } catch (err) {
      console.error('Error fetching leave types:', err);
      toast.error(getErrorMessage(err, 'Could not load leave types'));
    }
  };

  const loadEmployees = async (nextFilters = appliedFilters) => {
    try {
      const params = buildQueryParams({
        status: 'Active',
        ...(effectiveCompanyId ? { companyId: effectiveCompanyId } : {}),
        departmentId: nextFilters.departmentIds,
        designationId: nextFilters.designationIds,
        employeeGradeId: nextFilters.employeeGradeIds,
      });
      const res = await API.get('/employees', { params });
      setEmployees(res.data || []);
    } catch (err) {
      console.error('Error fetching employees:', err);
      toast.error(getErrorMessage(err, 'Could not load employees'));
    }
  };

  const loadRoles = async () => {
    try {
      const res = await API.get('/roles');
      setRoles(res.data || []);
    } catch (err) {
      console.error('Error fetching roles:', err);
      toast.error(getErrorMessage(err, 'Could not load roles'));
    }
  };
  const loadUsers = async () => {
    try {
      const res = await API.get('/users');
      setUsers(res.data || []);
    } catch (err) {
      console.error('Error fetching users:', err);
      toast.error(getErrorMessage(err, 'Could not load users'));
    }
  };

  const resolveActiveLeavePeriod = async (companyId) => {
    if (!companyId) return null;
    try {
      const activeRes = await API.get('/leavePeriods/active', { params: { companyId } });
      if (activeRes?.data?.startDate && activeRes?.data?.endDate) {
        return activeRes.data;
      }
    } catch (err) {
      // fallback below
    }

    const listRes = await API.get('/leavePeriods', {
      params: { companyId, status: 'Active' },
    });
    const rows = Array.isArray(listRes.data) ? listRes.data : [];
    if (!rows.length) return null;

    const today = toDateOnly(new Date());
    const windowMatch = rows.find((p) => isInRange(today, p.startDate, p.endDate));
    if (windowMatch) return windowMatch;

    const sorted = [...rows].sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
    return sorted[0] || null;
  };

  useEffect(() => {
    loadCompanies();
  }, [isSuperAdmin]);

  useEffect(() => {
    setCompanyScope(selectedCompanyId || user?.companyId || '');
  }, [selectedCompanyId, user?.companyId]);

  useEffect(() => {
    setFilters(defaultFilters);
    setAppliedFilters(defaultFilters);
    setSelectedEmployeeIds([]);
    setEmployees([]);
    setForm(defaultForm);
  }, [effectiveCompanyId]);

  useEffect(() => {
    loadDepartments();
    loadDesignations();
    loadEmployeeGrades();
    loadLeavePolicies();
    loadLeaveTypes();
    loadRoles();
    loadUsers();
  }, [effectiveCompanyId]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      const roleName = getEmployeeRoleName(emp);
      const experienceYears = getExperienceYears(emp.dateOfJoining);
      const designationOk =
        appliedFilters.designationIds.length === 0 ||
        appliedFilters.designationIds.includes(String(emp.designationId || ''));
      const gradeOk =
        appliedFilters.employeeGradeIds.length === 0 ||
        appliedFilters.employeeGradeIds.includes(String(emp.employeeGradeId || ''));
      const deptOk =
        appliedFilters.departmentIds.length === 0 ||
        appliedFilters.departmentIds.includes(String(emp.departmentId || emp.department?.departmentId || ''));
      const roleOk = appliedFilters.roleNames.length === 0 || appliedFilters.roleNames.includes(roleName);
      const experienceOk =
        appliedFilters.experienceBands.length === 0 ||
        appliedFilters.experienceBands.some((band) => matchesExperienceBand(experienceYears, band));
      if (!designationOk || !gradeOk || !deptOk || !roleOk || !experienceOk) return false;
      if (!q) return true;
      return [employeeName(emp), emp.staffNumber, emp.personalEmail, emp.mobileNumber]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [
    employees,
    appliedFilters.departmentIds,
    appliedFilters.designationIds,
    appliedFilters.employeeGradeIds,
    appliedFilters.experienceBands,
    appliedFilters.roleNames,
    roleMap,
    roleNameById,
    search,
  ]);

  const roleOptions = useMemo(() => {
    const fromRoles = (roles || [])
      .filter((r) => String(r.status || '').toLowerCase() !== 'inactive')
      .map((r) => String(r.roleName || '').trim())
      .filter((name) => name && !HIDDEN_ROLE_KEYS.has(normalizeRole(name)));
    if (fromRoles.length > 0) {
      return [...new Set(fromRoles)].sort((a, b) => a.localeCompare(b));
    }

    const values = new Set();
    employees.forEach((emp) => {
      const roleName = getEmployeeRoleName(emp);
      if (roleName) values.add(roleName);
    });
    return [...values].sort((a, b) => a.localeCompare(b));
  }, [employees, roles, roleMap, roleNameById]);

  const sortedEmployees = useMemo(() => {
    return [...filteredEmployees].sort((a, b) => {
      const aSel = selectedEmployeeIds.includes(a.staffId);
      const bSel = selectedEmployeeIds.includes(b.staffId);
      return Number(bSel) - Number(aSel);
    });
  }, [filteredEmployees, selectedEmployeeIds]);

  const allVisibleSelected = filteredEmployees.length > 0 && filteredEmployees.every((emp) => selectedEmployeeIds.includes(emp.staffId));

  const handleToggleAllVisible = () => {
    if (allVisibleSelected) {
      const visibleIds = new Set(filteredEmployees.map((e) => e.staffId));
      setSelectedEmployeeIds((prev) => prev.filter((id) => !visibleIds.has(id)));
      return;
    }

    const merged = new Set(selectedEmployeeIds);
    filteredEmployees.forEach((e) => merged.add(e.staffId));
    setSelectedEmployeeIds(Array.from(merged));
  };

  const handleToggleOne = (staffId) => {
    setSelectedEmployeeIds((prev) => (prev.includes(staffId) ? prev.filter((id) => id !== staffId) : [...prev, staffId]));
  };

  const handleSelectAllVisible = () => {
    const ids = filteredEmployees.map((emp) => emp.staffId);
    setSelectedEmployeeIds(ids);
  };

  const handleApplyFilters = async () => {
    setAppliedFilters(filters);
    setSelectedEmployeeIds([]);
    await loadEmployees(filters);
  };

  const openAllocation = () => {
    if (!selectedEmployeeIds.length) {
      toast.error('Select at least one employee');
      return;
    }
    setForm(defaultForm);
    setShowAllocateModal(true);
  };

  const handlePolicyChange = (leavePolicyId) => {
    const selectedPolicy = leavePolicies.find((p) => String(p.leavePolicyId) === String(leavePolicyId));
    setForm((prev) => ({
      ...prev,
      leavePolicyId,
      leaveTypeId: selectedPolicy?.leaveTypeId ? String(selectedPolicy.leaveTypeId) : '',
    }));
  };

  const allocateForOneEmployee = async (staffId, payload) => {
    await API.post('/leaveAllocations', {
      ...payload,
      staffId,
      createdBy: currentUserId,
      updatedBy: currentUserId,
    });
  };

  const handleAllocate = async (e) => {
    e.preventDefault();
    try {
      if (!selectedEmployeeIds.length) {
        Swal.fire('No employees selected', 'Select at least one employee and try again.', 'warning');
        return;
      }

      if (!form.leavePolicyId) {
        Swal.fire('Missing fields', 'Leave policy is required.', 'warning');
        return;
      }

      const selectedPolicy = leavePolicies.find((p) => String(p.leavePolicyId) === String(form.leavePolicyId));
      const derivedLeaveTypeId = selectedPolicy?.leaveTypeId;
      const resolvedCompanyId = selectedPolicy?.companyId || effectiveCompanyId;
      const selectedLeaveType = leaveTypes.find((lt) => String(lt.leaveTypeId) === String(derivedLeaveTypeId));

      if (!derivedLeaveTypeId) {
        Swal.fire('Invalid policy', 'Selected leave policy is not linked to a leave type.', 'warning');
        return;
      }
      if (!resolvedCompanyId) {
        Swal.fire('Invalid policy', 'Selected leave policy is not linked to a company.', 'warning');
        return;
      }

      const activePeriod = await resolveActiveLeavePeriod(resolvedCompanyId);
      if (!activePeriod?.startDate || !activePeriod?.endDate) {
        Swal.fire('No active leave period', 'Create or activate a leave period for this company first.', 'warning');
        return;
      }

      const mismatchedEmployees = employees.filter(
        (emp) =>
          selectedEmployeeIds.includes(emp.staffId) &&
          emp.department?.companyId &&
          String(emp.department.companyId) !== String(resolvedCompanyId)
      );
      if (mismatchedEmployees.length > 0) {
        Swal.fire('Company mismatch', 'Selected employees include records outside the policy company.', 'warning');
        return;
      }

      const requestedLeaves = Number(form.allocatedLeaves || 0);
      const maxAllocation = selectedLeaveType?.maxAllocationPertype;
      const overAllocationAllowed = Boolean(selectedLeaveType?.allowOverAllocation);

      if (
        !overAllocationAllowed &&
        maxAllocation !== null &&
        maxAllocation !== undefined &&
        requestedLeaves > Number(maxAllocation)
      ) {
        Swal.fire('Over limit', `Allocated leaves cannot exceed max allocation (${maxAllocation}).`, 'warning');
        return;
      }

      const payload = {
        companyId: Number(resolvedCompanyId),
        leaveTypeId: Number(derivedLeaveTypeId),
        leavePolicyId: Number(form.leavePolicyId),
        allocatedLeaves: Number(form.allocatedLeaves || 0),
        effectiveFrom: activePeriod.startDate,
        effectiveTo: activePeriod.endDate,
        notes: form.notes || null,
        status: 'Active',
      };

      setSaving(true);
      const results = await Promise.allSettled(selectedEmployeeIds.map((staffId) => allocateForOneEmployee(staffId, payload)));
      const successCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - successCount;
      const failureMessages = Array.from(
        new Set(
          results
            .filter((r) => r.status === 'rejected')
            .map((r) => getErrorMessage(r.reason, 'Allocation failed'))
            .filter(Boolean)
        )
      );

      if (successCount > 0) {
        Swal.fire('Done', `Leave allocated for ${successCount} employee(s).`, 'success');
      }
      if (failCount > 0) {
        const errorText = failureMessages.join(' | ');
        toast.error(errorText || `${failCount} employee(s) could not be allocated.`);
        Swal.fire('Partial failure', `${failCount} employee(s) could not be updated.${errorText ? `\n${errorText}` : ''}`, 'warning');
      }

      setShowAllocateModal(false);
      setSelectedEmployeeIds([]);
    } catch (err) {
      console.error('Leave allocation submit failed:', err);
      const msg = getErrorMessage(err, 'Allocation failed');
      toast.error(msg);
      Swal.fire('Error', String(msg), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const rows = parseCsvText(text);
      if (rows.length === 0) {
        toast.error('CSV file is empty or invalid');
        return;
      }

      const employeeByStaffNumber = new Map(
        employees.map((emp) => [String(emp.staffNumber || '').trim().toLowerCase(), emp])
      );
      const employeeByStaffId = new Map(employees.map((emp) => [String(emp.staffId || '').trim(), emp]));
      const policiesById = new Map(leavePolicies.map((p) => [String(p.leavePolicyId), p]));
      const policiesByName = new Map(
        leavePolicies.map((p) => [String(p.name || '').trim().toLowerCase(), p])
      );

      const activePeriodCache = new Map();
      const payloads = [];
      let skipped = 0;

      for (const row of rows) {
        const staffKey = String(row.staffNumber || '').trim().toLowerCase();
        const staffIdKey = String(row.staffId || '').trim();
        const policyIdKey = String(row.leavePolicyId || '').trim();
        const policyNameKey = String(row.leavePolicyName || '').trim().toLowerCase();
        const allocatedLeaves = Number(row.allocatedLeaves);

        const employee = employeeByStaffNumber.get(staffKey) || employeeByStaffId.get(staffIdKey);
        const policy = policiesById.get(policyIdKey) || policiesByName.get(policyNameKey);
        if (!employee || !policy || !Number.isFinite(allocatedLeaves) || allocatedLeaves < 0) {
          skipped += 1;
          continue;
        }

        const companyId = Number(policy.companyId || effectiveCompanyId);
        if (!companyId) {
          skipped += 1;
          continue;
        }

        if (!activePeriodCache.has(String(companyId))) {
          const period = await resolveActiveLeavePeriod(companyId);
          activePeriodCache.set(String(companyId), period || null);
        }
        const activePeriod = activePeriodCache.get(String(companyId));
        if (!activePeriod?.startDate || !activePeriod?.endDate) {
          skipped += 1;
          continue;
        }

        payloads.push({
          companyId,
          staffId: Number(employee.staffId),
          leaveTypeId: Number(policy.leaveTypeId),
          leavePolicyId: Number(policy.leavePolicyId),
          allocatedLeaves,
          effectiveFrom: activePeriod.startDate,
          effectiveTo: activePeriod.endDate,
          notes: String(row.notes || '').trim() || null,
          status: 'Active',
          createdBy: currentUserId,
          updatedBy: currentUserId,
        });
      }

      if (payloads.length === 0) {
        toast.error('No valid rows found in CSV');
        return;
      }

      const results = await Promise.allSettled(payloads.map((payload) => API.post('/leaveAllocations', payload)));
      const successCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - successCount;
      const suffix = skipped > 0 ? `, ${skipped} skipped` : '';

      if (failCount === 0) {
        Swal.fire('Uploaded!', `${successCount} leave allocations uploaded successfully${suffix}`, 'success');
      } else {
        Swal.fire('Completed with errors', `${successCount} uploaded, ${failCount} failed${suffix}`, 'warning');
      }
    } catch (err) {
      console.error('Bulk upload failed:', err);
      toast.error('Bulk upload failed');
    }
  };

  const downloadSampleTemplate = () => {
    const samplePolicy = leavePolicies[0];
    const headers = ['staffNumber', 'leavePolicyName', 'allocatedLeaves', 'notes'];
    const rows = [
      [
        'EMP001',
        String(samplePolicy?.name || 'Annual Leave Policy'),
        '12',
        'Annual allocation',
      ],
      [
        'EMP002',
        String(samplePolicy?.name || 'Annual Leave Policy'),
        '8',
        'Manual adjustment',
      ],
    ];

    const csv = [headers.join(','), ...rows.map((row) => row.map(csvValue).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'leave_allocation_bulk_upload_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const fetchActiveLeavePeriod = async () => {
      if (!form.leavePolicyId) {
        setActiveLeavePeriod(null);
        return;
      }

      const selectedPolicy = leavePolicies.find((p) => String(p.leavePolicyId) === String(form.leavePolicyId));
      const companyId = selectedPolicy?.companyId || effectiveCompanyId;
      if (!companyId) {
        setActiveLeavePeriod(null);
        return;
      }

      try {
        const resolved = await resolveActiveLeavePeriod(companyId);
        setActiveLeavePeriod(resolved || null);
      } catch (err) {
        setActiveLeavePeriod(null);
        toast.error(getErrorMessage(err, 'Could not resolve active leave period'));
      }
    };

    fetchActiveLeavePeriod();
  }, [form.leavePolicyId, leavePolicies, effectiveCompanyId]);

  return (
    <div className="h-full flex flex-col px-6">
      <MasterHeader
        search={search}
        setSearch={setSearch}
        onAddNew={openAllocation}
        onRefresh={handleApplyFilters}
        placeholder="Search by name, staff number, email or mobile..."
        buttonText={`Allocate (${selectedEmployeeIds.length})`}
        actions={
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={handleBulkUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl shadow-md font-semibold text-sm whitespace-nowrap transition-all hover:-translate-y-0.5"
            >
              <Upload size={16} /> Upload CSV
            </button>
            <button
              type="button"
              onClick={downloadSampleTemplate}
              className="inline-flex items-center gap-2 bg-slate-700 hover:bg-slate-800 text-white px-4 py-2.5 rounded-xl shadow-md font-semibold text-sm whitespace-nowrap transition-all hover:-translate-y-0.5"
            >
              <Download size={16} /> Download Sample
            </button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {isSuperAdmin && (
          <div>
            <FilterDropdown
              label="Company"
              isOpen={openCompanyFilter}
              onToggleOpen={() => setOpenCompanyFilter((prev) => !prev)}
              options={companies}
              selectedValues={companyScope ? [String(companyScope)] : []}
              onToggleValue={(value) =>
                setCompanyScope((prev) => (String(prev) === String(value) ? '' : String(value)))
              }
              getOptionKey={(option) => String(option.companyId)}
              getOptionLabel={(option) => option.companyName}
              placeholder="Select Company"
              showSingleLabel
            />
          </div>
        )}

        <div>
          <FilterDropdown
            label="Department"
            isOpen={openDepartmentFilter}
            onToggleOpen={() => setOpenDepartmentFilter((prev) => !prev)}
            options={departments}
            selectedValues={filters.departmentIds}
            onToggleValue={(value) =>
              setFilters((p) => ({
                ...p,
                departmentIds: toggleValue(p.departmentIds, String(value)),
              }))
            }
            getOptionKey={(option) => String(option.departmentId)}
            getOptionLabel={(option) => option.departmentName}
            placeholder="Select Department"
            maxHeightClass="max-h-56"
            renderTop={
              departments.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.departmentIds.length === departments.length}
                    onChange={() =>
                      setFilters((p) => ({
                        ...p,
                        departmentIds:
                          p.departmentIds.length === departments.length
                            ? []
                            : departments.map((d) => String(d.departmentId)),
                      }))
                    }
                  />
                  <span>Select All Departments</span>
                </label>
              ) : null
            }
          />
        </div>

        <div>
          <FilterDropdown
            label="Role"
            isOpen={openRoleFilter}
            onToggleOpen={() => setOpenRoleFilter((prev) => !prev)}
            options={roleOptions}
            selectedValues={filters.roleNames}
            onToggleValue={(value) =>
              setFilters((p) => ({
                ...p,
                roleNames: toggleValue(p.roleNames, value),
              }))
            }
            getOptionKey={(option) => option}
            getOptionLabel={(option) => option}
            placeholder="Select Role"
            renderTop={
              roleOptions.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.roleNames.length === roleOptions.length}
                    onChange={() =>
                      setFilters((p) => ({
                        ...p,
                        roleNames: p.roleNames.length === roleOptions.length ? [] : [...roleOptions],
                      }))
                    }
                  />
                  <span>Select All Roles</span>
                </label>
              ) : null
            }
          />
        </div>

        <div>
          <FilterDropdown
            label="Grade"
            isOpen={openGradeFilter}
            onToggleOpen={() => setOpenGradeFilter((prev) => !prev)}
            options={employeeGrades}
            selectedValues={filters.employeeGradeIds}
            onToggleValue={(value) =>
              setFilters((p) => ({
                ...p,
                employeeGradeIds: toggleValue(p.employeeGradeIds, String(value)),
              }))
            }
            getOptionKey={(option) => String(option.employeeGradeId)}
            getOptionLabel={(option) => option.employeeGradeName}
            placeholder="Select Grade"
            maxHeightClass="max-h-56"
            renderTop={
              employeeGrades.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.employeeGradeIds.length === employeeGrades.length}
                    onChange={() =>
                      setFilters((p) => ({
                        ...p,
                        employeeGradeIds:
                          p.employeeGradeIds.length === employeeGrades.length
                            ? []
                            : employeeGrades.map((g) => String(g.employeeGradeId)),
                      }))
                    }
                  />
                  <span>Select All Grades</span>
                </label>
              ) : null
            }
          />
        </div>

        <div>
          <FilterDropdown
            label="Designation"
            isOpen={openDesignationFilter}
            onToggleOpen={() => setOpenDesignationFilter((prev) => !prev)}
            options={designations}
            selectedValues={filters.designationIds}
            onToggleValue={(value) =>
              setFilters((p) => ({
                ...p,
                designationIds: toggleValue(p.designationIds, String(value)),
              }))
            }
            getOptionKey={(option) => String(option.designationId)}
            getOptionLabel={(option) => option.designationName}
            placeholder="Select Designation"
            maxHeightClass="max-h-56"
            renderTop={
              designations.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.designationIds.length === designations.length}
                    onChange={() =>
                      setFilters((p) => ({
                        ...p,
                        designationIds:
                          p.designationIds.length === designations.length
                            ? []
                            : designations.map((d) => String(d.designationId)),
                      }))
                    }
                  />
                  <span>Select All Designations</span>
                </label>
              ) : null
            }
          />
        </div>

        <div>
          <FilterDropdown
            label="Experience"
            isOpen={openExperienceFilter}
            onToggleOpen={() => setOpenExperienceFilter((prev) => !prev)}
            options={[
              { value: 'lt1', label: 'Below 1 Year' },
              { value: '1to3', label: '1 to 3 Years' },
              { value: '3to5', label: '3 to 5 Years' },
              { value: '5plus', label: '5+ Years' },
            ]}
            selectedValues={filters.experienceBands}
            onToggleValue={(value) =>
              setFilters((p) => ({
                ...p,
                experienceBands: toggleValue(p.experienceBands, value),
              }))
            }
            getOptionKey={(option) => option.value}
            getOptionLabel={(option) => option.label}
            placeholder="Select Experience"
            renderTop={
              true ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.experienceBands.length === 4}
                    onChange={() =>
                      setFilters((p) => ({
                        ...p,
                        experienceBands:
                          p.experienceBands.length === 4 ? [] : ['lt1', '1to3', '3to5', '5plus'],
                      }))
                    }
                  />
                  <span>Select All Experience</span>
                </label>
              ) : null
            }
          />
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFilters(defaultFilters)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={handleApplyFilters}
          className="h-9 rounded-lg bg-indigo-600 px-3 text-sm text-white"
        >
          Apply
        </button>
        <button
          type="button"
          onClick={handleSelectAllVisible}
          className="h-9 rounded-lg bg-emerald-600 px-3 text-sm text-white"
        >
          Select All Employees
        </button>
      </div>

      {selectedEmployeeIds.length > 0 && (
        <div className="mb-4 text-sm text-slate-600 bg-indigo-50 px-4 py-2 rounded-lg border border-indigo-100">
          <span className="font-semibold">{selectedEmployeeIds.length}</span> employee
          {selectedEmployeeIds.length > 1 ? 's' : ''} selected
        </div>
      )}

      <MasterTable
        columns={[
          (
            <input
              type="checkbox"
              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
              checked={allVisibleSelected}
              onChange={handleToggleAllVisible}
              aria-label="Select all"
            />
          ),
          'Employee',
          'Role',
          'Designation',
          'Grade',
          'Department',
        ]}
        emptyMessage="No employees found for the selected filters."
      >
        {sortedEmployees.map((emp) => (
          <tr
            key={emp.staffId}
            className={`border-t hover:bg-gray-50 ${selectedEmployeeIds.includes(emp.staffId) ? 'bg-indigo-50' : ''}`}
          >
            <td className="py-3 px-4">
              <input
                type="checkbox"
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                checked={selectedEmployeeIds.includes(emp.staffId)}
                onChange={() => handleToggleOne(emp.staffId)}
                aria-label={`Select ${employeeName(emp)}`}
              />
            </td>
            <td className="py-3 px-4 text-slate-700 font-medium">{employeeName(emp)}</td>
            <td className="py-3 px-4 text-slate-600">{getEmployeeRoleName(emp) || '-'}</td>
            <td className="py-3 px-4 text-slate-600">{designationMap.get(String(emp.designationId || '')) || '-'}</td>
            <td className="py-3 px-4 text-slate-600">{gradeMap.get(String(emp.employeeGradeId || '')) || '-'}</td>
            <td className="py-3 px-4 text-slate-600">{emp.department?.departmentName || '-'}</td>
          </tr>
        ))}
      </MasterTable>

      <Modal
        isOpen={showAllocateModal}
        onClose={() => setShowAllocateModal(false)}
        title="Allocate Leave"
        icon={FileBarChart}
      >
        <form onSubmit={handleAllocate} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Leave Policy</label>
              <select
                value={form.leavePolicyId}
                onChange={(e) => handlePolicyChange(e.target.value)}
                className="w-full border rounded-lg px-3 py-2"
              >
                <option value="">Select policy</option>
                {leavePolicies.map((p) => (
                  <option key={p.leavePolicyId} value={p.leavePolicyId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Leave Type</label>
              <input
                value={
                  leavePolicies.find((p) => String(p.leavePolicyId) === String(form.leavePolicyId))?.leaveType?.leaveTypeName ||
                  leavePolicies.find((p) => String(p.leavePolicyId) === String(form.leavePolicyId))?.leaveType?.name ||
                  '-'
                }
                readOnly
                className="w-full border rounded-lg px-3 py-2 bg-slate-50 text-slate-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Allocated Leaves</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={form.allocatedLeaves}
                onChange={(e) => setForm((p) => ({ ...p, allocatedLeaves: e.target.value }))}
                className="w-full border rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Carry Forward</label>
              <input
                value="Auto-calculated from previous leave period"
                readOnly
                className="w-full border rounded-lg px-3 py-2 bg-slate-50 text-slate-600"
              />
            </div>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            Active Leave Period: {activeLeavePeriod?.name || '-'} ({activeLeavePeriod?.startDate || '-'} to {activeLeavePeriod?.endDate || '-'})
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Notes</label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="w-full border rounded-lg px-3 py-2"
              rows={3}
              placeholder="Optional"
            />
          </div>

          <div className="text-sm text-slate-600">Selected employees: <span className="font-semibold">{selectedEmployeeIds.length}</span></div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAllocateModal(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Allocate'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
