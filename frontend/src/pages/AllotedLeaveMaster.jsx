import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ListChecks, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import Swal from 'sweetalert2';
import API from '../api';
import { useAuth } from '../auth/AuthContext';

import MasterHeader from '../components/common/MasterHeader';
import MasterTable from '../components/common/MasterTable';
import useClickOutside from '../hooks/useClickOutside';

const normalizeRole = (role) => String(role || '').replace(/\s+/g, '').toLowerCase();
const toNumber = (value) => Number(value || 0);
const employeeName = (emp) => [emp?.firstName, emp?.middleName, emp?.lastName].filter(Boolean).join(' ') || `#${emp?.staffId || ''}`;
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

const defaultFilters = {
  designationIds: [],
  employeeGradeIds: [],
  leaveTypeIds: [],
  leavePolicyIds: [],
  statuses: [],
};

export default function AllotedLeaveMaster({ userRole, selectedCompanyId }) {
  const { user } = useAuth();
  const isSuperAdmin = normalizeRole(userRole || user?.role) === 'superadmin';

  const [companyScope, setCompanyScope] = useState(selectedCompanyId || user?.companyId || '');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState(defaultFilters);
  const [appliedFilters, setAppliedFilters] = useState(defaultFilters);
  const [openCompanyFilter, setOpenCompanyFilter] = useState(false);
  const [openDesignationFilter, setOpenDesignationFilter] = useState(false);
  const [openGradeFilter, setOpenGradeFilter] = useState(false);
  const [openLeaveTypeFilter, setOpenLeaveTypeFilter] = useState(false);
  const [openLeavePolicyFilter, setOpenLeavePolicyFilter] = useState(false);
  const [openStatusFilter, setOpenStatusFilter] = useState(false);

  const [companies, setCompanies] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [employeeGrades, setEmployeeGrades] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [leavePolicies, setLeavePolicies] = useState([]);
  const [leavePeriods, setLeavePeriods] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [editingAllocation, setEditingAllocation] = useState(null);
  const [editedAllocatedLeaves, setEditedAllocatedLeaves] = useState('');
  const [savingAllocation, setSavingAllocation] = useState(false);
  const [deletingAllocationId, setDeletingAllocationId] = useState(null);

  const effectiveCompanyId = isSuperAdmin
    ? (companyScope || selectedCompanyId || '')
    : (selectedCompanyId || user?.companyId || user?.company?.companyId || '');

  const designationMap = useMemo(() => new Map((designations || []).map((d) => [String(d.designationId), d.designationName])), [designations]);
  const gradeMap = useMemo(() => new Map((employeeGrades || []).map((g) => [String(g.employeeGradeId), g.employeeGradeName])), [employeeGrades]);
  const leavePeriodMap = useMemo(
    () =>
      new Map(
        (leavePeriods || []).map((p) => [
          `${p.companyId}|${p.startDate}|${p.endDate}`,
          p.name,
        ])
      ),
    [leavePeriods]
  );
  const activeLeavePeriod = useMemo(() => {
    if (!effectiveCompanyId) return null;
    const today = toDateOnly(new Date());
    const candidates = (leavePeriods || []).filter(
      (p) => String(p.companyId || '') === String(effectiveCompanyId) && (!p.status || p.status === 'Active')
    );
    if (!candidates.length) return null;
    const match = candidates.find((p) => isInRange(today, p.startDate, p.endDate));
    if (match) return match;
    const sorted = [...candidates].sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
    return sorted[0] || null;
  }, [leavePeriods, effectiveCompanyId]);
  const hasActiveLeavePeriod = Boolean(activeLeavePeriod?.startDate && activeLeavePeriod?.endDate);
  const visibleLeavePolicies = useMemo(() => (
    leavePolicies.filter((p) =>
      filters.leaveTypeIds.length === 0 || filters.leaveTypeIds.includes(String(p.leaveTypeId))
    )
  ), [leavePolicies, filters.leaveTypeIds]);

  const loadCompanies = async () => {
    if (!isSuperAdmin) return;
    try {
      const res = await API.get('/companies');
      setCompanies(res.data || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load companies'));
    }
  };

  const loadDesignations = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId } : {};
      const res = await API.get('/designations', { params });
      setDesignations((res.data || []).filter((d) => d.status === 'Active'));
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load designations'));
    }
  };

  const loadEmployeeGrades = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId } : {};
      const res = await API.get('/employeeGrades', { params });
      setEmployeeGrades((res.data || []).filter((g) => g.status === 'Active'));
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load grades'));
    }
  };

  const loadLeaveTypes = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId, status: 'Active' } : { status: 'Active' };
      const res = await API.get('/leaveTypes', { params });
      setLeaveTypes(res.data || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load leave types'));
    }
  };

  const loadLeavePolicies = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId, status: 'Active' } : { status: 'Active' };
      const res = await API.get('/leavePolicies', { params });
      setLeavePolicies(res.data || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load leave policies'));
    }
  };

  const loadLeavePeriods = async () => {
    try {
      const params = effectiveCompanyId ? { companyId: effectiveCompanyId } : {};
      const res = await API.get('/leavePeriods', { params });
      setLeavePeriods(res.data || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load leave periods'));
    }
  };

  const loadAllocations = async (nextFilters = appliedFilters) => {
    try {
      setLoading(true);
      const params = buildQueryParams({
        ...(effectiveCompanyId ? { companyId: effectiveCompanyId } : {}),
        leaveTypeId: nextFilters.leaveTypeIds,
        leavePolicyId: nextFilters.leavePolicyIds,
        status: nextFilters.statuses,
      });
      const res = await API.get('/leaveAllocations', { params });
      setAllocations(res.data || []);
    } catch (err) {
      setAllocations([]);
      toast.error(getErrorMessage(err, 'Could not load allocations'));
    } finally {
      setLoading(false);
    }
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
    setAllocations([]);
  }, [effectiveCompanyId]);

  useEffect(() => {
    loadDesignations();
    loadEmployeeGrades();
    loadLeaveTypes();
    loadLeavePolicies();
    loadLeavePeriods();
  }, [effectiveCompanyId]);

  const filteredAllocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (allocations || []).filter((row) => {
      const emp = row.employee || {};
      const designationId = String(emp.designationId || '');
      const gradeId = String(emp.employeeGradeId || '');

      if (!hasActiveLeavePeriod) return false;
      if (
        String(row.effectiveFrom || '') !== String(activeLeavePeriod.startDate) ||
        String(row.effectiveTo || '') !== String(activeLeavePeriod.endDate)
      ) {
        return false;
      }

      if (appliedFilters.designationIds.length > 0 && !appliedFilters.designationIds.includes(designationId)) return false;
      if (appliedFilters.employeeGradeIds.length > 0 && !appliedFilters.employeeGradeIds.includes(gradeId)) return false;

      if (!q) return true;
      const available = toNumber(row.carryForwardFromPrevious) + toNumber(row.totalAccruedTillDate) - toNumber(row.usedLeaves);
      return [
        row.employee?.staffNumber,
        employeeName(emp),
        row.leaveType?.name,
        row.leavePolicy?.name,
        row.status,
        designationMap.get(designationId),
        gradeMap.get(gradeId),
        String(available),
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [allocations, appliedFilters.designationIds, appliedFilters.employeeGradeIds, search, designationMap, gradeMap, activeLeavePeriod, hasActiveLeavePeriod]);

  const handleApplyFilters = async () => {
    setAppliedFilters(filters);
    await loadAllocations(filters);
  };

  const openEditAllocation = (allocation) => {
    setEditingAllocation(allocation);
    setEditedAllocatedLeaves(String(allocation.allocatedLeaves ?? 0));
  };

  const handleUpdateAllocation = async (event) => {
    event.preventDefault();
    if (!editingAllocation) return;

    const allocatedLeaves = Number(editedAllocatedLeaves);
    if (!Number.isFinite(allocatedLeaves) || allocatedLeaves < 0) {
      toast.error('Allocated leaves must be a non-negative number');
      return;
    }

    try {
      setSavingAllocation(true);
      await API.put(`/leaveAllocations/${editingAllocation.leaveAllocationId}`, {
        allocatedLeaves,
        updatedBy: user?.userId ?? user?.id ?? null,
      });
      toast.success('Leave allocation updated');
      setEditingAllocation(null);
      await loadAllocations(appliedFilters);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not update leave allocation'));
    } finally {
      setSavingAllocation(false);
    }
  };

  const handleDeleteAllocation = async (allocation) => {
    const result = await Swal.fire({
      title: 'Delete this leave allocation?',
      text: `${employeeName(allocation.employee)} — ${allocation.leaveType?.name || allocation.leavePolicy?.name || 'Leave allocation'}. Deleting it may clear the allocation link from related leave requests.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Delete allocation',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#dc2626',
    });
    if (!result.isConfirmed) return;

    try {
      setDeletingAllocationId(allocation.leaveAllocationId);
      await API.delete(`/leaveAllocations/${allocation.leaveAllocationId}`);
      toast.success('Leave allocation deleted');
      await loadAllocations(appliedFilters);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not delete leave allocation'));
    } finally {
      setDeletingAllocationId(null);
    }
  };

  return (
    <div className="h-full flex flex-col px-6">
      <MasterHeader
        search={search}
        setSearch={setSearch}
        onAddNew={handleApplyFilters}
        onRefresh={handleApplyFilters}
        placeholder="Search allocated leaves..."
        buttonText="Apply Filters"
      />

      <div className="mb-4 flex flex-wrap items-start gap-6">
        {isSuperAdmin && (
          <div className="min-w-[220px] flex-1">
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

        <div className="min-w-[220px] flex-1">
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

        <div className="min-w-[220px] flex-1">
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

        <div className="min-w-[220px] flex-1">
          <FilterDropdown
            label="Leave Type"
            isOpen={openLeaveTypeFilter}
            onToggleOpen={() => setOpenLeaveTypeFilter((prev) => !prev)}
            options={leaveTypes}
            selectedValues={filters.leaveTypeIds}
            onToggleValue={(value) =>
              setFilters((p) => ({
                ...p,
                leaveTypeIds: toggleValue(p.leaveTypeIds, String(value)),
                leavePolicyIds: [],
              }))
            }
            getOptionKey={(option) => String(option.leaveTypeId)}
            getOptionLabel={(option) => option.leaveTypeName || option.name}
            placeholder="Select Leave Type"
            maxHeightClass="max-h-56"
            renderTop={
              leaveTypes.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.leaveTypeIds.length === leaveTypes.length}
                    onChange={() =>
                      setFilters((p) => ({
                        ...p,
                        leaveTypeIds:
                          p.leaveTypeIds.length === leaveTypes.length
                            ? []
                            : leaveTypes.map((lt) => String(lt.leaveTypeId)),
                        leavePolicyIds: [],
                      }))
                    }
                  />
                  <span>Select All Leave Types</span>
                </label>
              ) : null
            }
          />
        </div>

        <div className="min-w-[220px] flex-1">
          <FilterDropdown
            label="Leave Policy"
            isOpen={openLeavePolicyFilter}
            onToggleOpen={() => setOpenLeavePolicyFilter((prev) => !prev)}
            options={visibleLeavePolicies}
            selectedValues={filters.leavePolicyIds}
            onToggleValue={(value) =>
              setFilters((prev) => ({
                ...prev,
                leavePolicyIds: toggleValue(prev.leavePolicyIds, String(value)),
              }))
            }
            getOptionKey={(option) => String(option.leavePolicyId)}
            getOptionLabel={(option) => option.name}
            placeholder="Select Leave Policy"
            maxHeightClass="max-h-56"
            renderTop={
              visibleLeavePolicies.length > 0 ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.leavePolicyIds.length === visibleLeavePolicies.length}
                    onChange={() =>
                      setFilters((prev) => ({
                        ...prev,
                        leavePolicyIds:
                          prev.leavePolicyIds.length === visibleLeavePolicies.length
                            ? []
                            : visibleLeavePolicies.map((p) => String(p.leavePolicyId)),
                      }))
                    }
                  />
                  <span>Select All Leave Policies</span>
                </label>
              ) : null
            }
          />
        </div>

        <div className="min-w-[200px] flex-1">
          <FilterDropdown
            label="Status"
            isOpen={openStatusFilter}
            onToggleOpen={() => setOpenStatusFilter((prev) => !prev)}
            options={['Active', 'Expired', 'Cancelled'].map((value) => ({ value, label: value }))}
            selectedValues={filters.statuses}
            onToggleValue={(value) =>
              setFilters((prev) => ({
                ...prev,
                statuses: toggleValue(prev.statuses, value),
              }))
            }
            getOptionKey={(option) => option.value}
            getOptionLabel={(option) => option.label}
            placeholder="Select Status"
            renderTop={
              true ? (
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 border-b border-slate-100 mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-500"
                    checked={filters.statuses.length === 3}
                    onChange={() =>
                      setFilters((prev) => ({
                        ...prev,
                        statuses: prev.statuses.length === 3 ? [] : ['Active', 'Expired', 'Cancelled'],
                      }))
                    }
                  />
                  <span>Select All Statuses</span>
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
      </div>

      <MasterTable
        loading={loading}
        columns={[
          'Employee',
          'Designation',
          'Grade',
          'Policy',
          'Allocated',
          'CarryFwd',
          'Accrued Till Now',
          'Used',
          'Available',
          'Period',
          'Actions',
        ]}
      >
        {filteredAllocations.map((row) => {
          const available = toNumber(row.carryForwardFromPrevious) + toNumber(row.totalAccruedTillDate) - toNumber(row.usedLeaves);
          const emp = row.employee || {};
          return (
            <tr key={row.leaveAllocationId} className="border-t hover:bg-gray-50">
              <td className="py-3 px-4">{employeeName(emp)}</td>
              <td className="py-3 px-4">{designationMap.get(String(emp.designationId || '')) || '-'}</td>
              <td className="py-3 px-4">{gradeMap.get(String(emp.employeeGradeId || '')) || '-'}</td>
              <td className="py-3 px-4">{row.leavePolicy?.name || '-'}</td>
              <td className="py-3 px-4">{row.allocatedLeaves}</td>
              <td className="py-3 px-4">{row.carryForwardFromPrevious}</td>
              <td className="py-3 px-4">{row.totalAccruedTillDate}</td>
              <td className="py-3 px-4">{row.usedLeaves}</td>
              <td className="py-3 px-4">{available.toFixed(2)}</td>
              <td className="py-3 px-4">
                {leavePeriodMap.get(`${row.companyId}|${row.effectiveFrom}|${row.effectiveTo}`) || '-'}
              </td>
              <td className="py-3 px-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditAllocation(row)}
                    disabled={deletingAllocationId === row.leaveAllocationId}
                    aria-label={`Edit allocation for ${employeeName(emp)}`}
                    title="Edit allocated leaves"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 shadow-sm hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteAllocation(row)}
                    disabled={deletingAllocationId === row.leaveAllocationId}
                    aria-label={`Delete allocation for ${employeeName(emp)}`}
                    title="Delete allocation"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 shadow-sm hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </MasterTable>

      {editingAllocation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleUpdateAllocation}
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-lg font-semibold text-slate-800">Edit Leave Allocation</h2>
            <p className="mt-1 text-sm text-slate-500">
              {employeeName(editingAllocation.employee)} · {editingAllocation.leavePolicy?.name || editingAllocation.leaveType?.name || 'Leave'}
            </p>
            <label className="mt-5 block text-sm font-medium text-slate-700" htmlFor="allocated-leaves-edit">
              Allocated leaves
            </label>
            <input
              id="allocated-leaves-edit"
              type="number"
              min="0"
              step="0.5"
              value={editedAllocatedLeaves}
              onChange={(event) => setEditedAllocatedLeaves(event.target.value)}
              required
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
            <p className="mt-2 text-xs text-slate-500">
              The backend will enforce the leave type’s allocation limit.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAllocation(null)}
                disabled={savingAllocation}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAllocation}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {savingAllocation ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {!loading && filteredAllocations.length === 0 ? (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
          <ListChecks className="inline-block w-4 h-4 mr-2" />
          {hasActiveLeavePeriod
            ? `No allocated leave records found for the current active leave period${activeLeavePeriod?.name ? ` (${activeLeavePeriod.name})` : ''}.`
            : 'No active leave period found for the selected company.'}
        </div>
      ) : null}
    </div>
  );
}
