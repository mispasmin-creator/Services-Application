import React, { useState, useEffect, useRef } from 'react';
import Pagination from '../components/ui/Pagination';
import { usePagination } from '../lib/usePagination';
import {
  Search, Database, Loader2, CheckCircle2,
  Wrench, Zap, X, BookOpen, ShieldCheck,
  ShieldAlert, AlertTriangle, AlertCircle,
  ExternalLink, Eye, CheckSquare, RefreshCw, Upload
} from 'lucide-react';
import useDataStore from '../store/useDataStore';
import { cn, formatCurrency, nowDateTime, getDriveViewUrl, formatDateForSubmit, formatDate, uploadFileToDrive } from '../lib/utils';

const FIX_FIELDS = [
  { key: 'billNo', label: 'Bill No', kind: 'text' },
  { key: 'amount', label: 'Total Amount', kind: 'number' },
  { key: 'tdsAmount', label: 'TDS Amount', kind: 'number' },
  { key: 'vendor', label: 'Vendor', kind: 'text' },
  { key: 'location', label: 'Location', kind: 'text' },
  { key: 'description', label: 'Work Description', kind: 'text', wide: true },
  { key: 'remark', label: 'Remark', kind: 'text', wide: true },
];

const buildFixForm = (item) => ({
  billNo: item?.billNo || '',
  billCopy: item?.billCopy || '',
  amount: item?.amount ?? '',
  tdsAmount: item?.tdsAmount ?? '',
  vendor: item?.vendor || '',
  location: item?.location || '',
  description: item?.description || '',
  remark: item?.remark || '',
});

const clip = (s, n = 40) => (String(s).length > n ? `${String(s).slice(0, n)}...` : String(s));
import useAuthStore from '../store/useAuthStore';
import { getAllowedTabs, isViewOnly } from '../lib/permissions';
import useStickyTableHead from '../hooks/useStickyTableHead';
import { computePlannedDate } from '../lib/tatUtils';

const Tally = () => {
  const { user: currentUser } = useAuthStore();
  const viewOnly = isViewOnly(currentUser);
  const { services, loading, updateService, fetchData, isFirmActive } = useDataStore();

  // Re-render when TAT extra days change
  const [searchTerm, setSearchTerm] = useState('');
  const [firmFilter, setFirmFilter] = useState('All');
  const [activeTab, setActiveTab] = useState('audit'); // 'audit', 'rectify', 'tally', 'completed'
  const [isSaving, setIsSaving] = useState(false);
  const tableScrollRef = useRef(null);
  useStickyTableHead(tableScrollRef);
  
  // Modals state
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isRectifyModalOpen, setIsRectifyModalOpen] = useState(false);
  const [isTallyModalOpen, setIsTallyModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  
  // Input fields for modals
  const [auditRemarks, setAuditRemarks] = useState('');
  const [rectificationReason, setRectificationReason] = useState('');
  const [showRectificationInput, setShowRectificationInput] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [tallyVoucher, setTallyVoucher] = useState('');
  const [tallyDate, setTallyDate] = useState('');
  const [tallyRemarks, setTallyRemarks] = useState('');
  const [fixForm, setFixForm] = useState(buildFixForm(null));
  const [showFixDetails, setShowFixDetails] = useState(false);
  const [fixUploading, setFixUploading] = useState(false);
  const [fixUploadError, setFixUploadError] = useState('');
  const [fixFileName, setFixFileName] = useState('');
  const fixFileInputRef = useRef(null);

  // Show services where bill has been uploaded (same as Bills → History)
  const serviceTally = services
    .filter(s => !!s.actual1)
    .map(s => ({
      ...s,
      type: 'Service',
      paidTo: s.vendor,
      tallyStatus: (s.status5 === 'Completed' || s.actual5) ? 'Completed' : 'Tally Pending',
      tallyVoucher: s.remarks5 || '',
      netAmount: s.amount - (s.tdsAmount || 0),
    }));

  const allTally = [...serviceTally];

  // Map items with audit status and comments
  const mappedTally = allTally.map(item => {
    let auditStatus = '';
    let auditRemarks = '';

    if (item.type === 'Service') {
      if (item.status4 === 'Audited') {
        auditStatus = 'Audited';
        auditRemarks = item.remarks4 || '';
      } else {
        auditStatus = item.status3 || '';
        auditRemarks = item.remarks3 || '';
      }
    } else {
      auditStatus = item.planned2 || '';
      auditRemarks = item.remarks || '';
    }

    // Build combined remarks: Audit remark + Rectify remark (for tally & completed stages)
    // auditRemark  = remarks3 (Audit Stage)
    // rectifyRemark = remarks4 (Rectify Stage)
    let combinedAuditRemarks = '';
    if (item.type === 'Service') {
      const r3 = (item.remarks3 || '').trim();
      const r4 = (item.remarks4 || '').trim();
      if (r3 && r4) {
        combinedAuditRemarks = `[Audit] ${r3} | [Rectify] ${r4}`;
      } else if (r3) {
        combinedAuditRemarks = `[Audit] ${r3}`;
      } else if (r4) {
        combinedAuditRemarks = `[Rectify] ${r4}`;
      }
    } else {
      combinedAuditRemarks = (item.remarks || '').trim();
    }

    // Determine stage
    let stage = 'audit';
    if (item.tallyStatus === 'Completed') {
      stage = 'completed';
    } else if (item.type === 'Service') {
      if (item.status3 === 'Rectify' && item.status4 !== 'Audited') {
        stage = 'rectify';
      } else if (item.status3 === 'Audited' || item.status4 === 'Audited') {
        stage = 'tally';
      } else {
        stage = 'audit';
      }
    } else {
      if (auditStatus === 'Rectify') {
        stage = 'rectify';
      } else if (auditStatus === 'Audited' || auditStatus === 'Done') {
        stage = 'tally';
      } else {
        stage = 'audit';
      }
    }

    return {
      ...item,
      auditStatus,
      auditRemarks,
      combinedAuditRemarks,
      stage
    };
  });

  // Unique firm names for dropdown
  const firmOptions = ['All', ...Array.from(new Set(mappedTally.map(t => t.firmName).filter(Boolean))).sort()];

  // Filter based on Firm Name and Search Term
  let filteredTally = mappedTally;
  if (firmFilter !== 'All') {
    filteredTally = filteredTally.filter(t => (t.firmName || '') === firmFilter);
  }
  if (searchTerm) {
    filteredTally = filteredTally.filter(t =>
      t.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (t.paidTo || '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  }

  // Count elements per stage for the filtered set
  const auditCount = filteredTally.filter(t => t.stage === 'audit').length;
  const rectifyCount = filteredTally.filter(t => t.stage === 'rectify').length;
  const tallyCount = filteredTally.filter(t => t.stage === 'tally').length;
  const completedCount = filteredTally.filter(t => t.stage === 'completed').length;

  const activeTabItems = filteredTally.filter(t => t.stage === activeTab);
  const pagination = usePagination(activeTabItems, `${activeTab}|${searchTerm}|${firmFilter}`);
  
  // Total Accounting amount computed on completed vouchers
  const totalAmountCompleted = filteredTally
    .filter(t => t.stage === 'completed')
    .reduce((sum, t) => sum + (t.netAmount || 0), 0);

  const tallyTabsConfig = [
    { id: 'audit', label: '1. Audit Stage', count: auditCount, colorClass: 'bg-amber-100 text-amber-700' },
    { id: 'rectify', label: '2. Rectify Stage', count: rectifyCount, colorClass: 'bg-rose-100 text-rose-700' },
    { id: 'tally', label: '3. Tally Entry', count: tallyCount, colorClass: 'bg-indigo-100 text-indigo-700' },
    { id: 'completed', label: 'Completed', count: completedCount, colorClass: 'bg-emerald-100 text-emerald-700' }
  ];
  const visibleTabs = getAllowedTabs(currentUser, 'Tally', tallyTabsConfig);
  const visibleTabIds = visibleTabs.map(t => t.id).join(',');

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabIds, activeTab]);

  // Modals Open Triggers
  const openAuditModal = (item) => {
    setSelectedItem(item);
    setAuditRemarks('');
    setRectificationReason('');
    setShowRectificationInput(false);
    setIsAuditModalOpen(true);
  };

  const openRectifyModal = (item) => {
    setSelectedItem(item);
    setResolutionNote('');
    setFixForm(buildFixForm(item));
    setShowFixDetails(false);
    setFixUploadError('');
    setFixFileName('');
    setIsRectifyModalOpen(true);
  };

  const handleFixFileUpload = async (file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setFixUploadError('File too large. Max 10MB.'); return; }
    setFixUploading(true);
    setFixUploadError('');
    try {
      const url = await uploadFileToDrive(file);
      if (!url || url.includes('script.googleusercontent.com') || url.includes('macros/echo')) {
        throw new Error('Invalid file URL.');
      }
      if (!url.includes('supabase.co') && !url.includes('drive.google.com')) {
        throw new Error('Unexpected URL format.');
      }
      setFixForm(prev => ({ ...prev, billCopy: url }));
      setFixFileName(file.name);
    } catch (err) {
      setFixUploadError('Upload error: ' + err.message);
    } finally {
      setFixUploading(false);
      if (fixFileInputRef.current) fixFileInputRef.current.value = '';
    }
  };

  const openTallyModal = (item) => {
    setSelectedItem(item);
    setTallyVoucher(item.tallyVoucher || '');
    setTallyDate(new Date().toISOString().split('T')[0]);
    setTallyRemarks('');
    setIsTallyModalOpen(true);
  };

  // Stage updates execution
  const handleAuditSubmit = async (status, remarks = '') => {
    setIsAuditModalOpen(false);
    setIsSaving(true);
    try {
      if (selectedItem?.type === 'Service') {
        await updateService(selectedItem.sheetRowIndex, {
          actual3: nowDateTime(),
          status3: status,
          remarks3: remarks || (status === 'Audited' ? 'Approved in Audit' : '')
        });
      }
    } catch (err) {
      alert(`Error updating audit state: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRectifySubmit = async (e) => {
    e.preventDefault();
    if (fixUploading) return;

    const changedFields = {};
    const changeLabels = [];
    for (const f of FIX_FIELDS) {
      if (f.kind === 'number') {
        const next = fixForm[f.key] === '' ? 0 : Number(fixForm[f.key]);
        if (!Number.isFinite(next) || next < 0) {
          alert(`${f.label} must be a valid non-negative number.`);
          return;
        }
        const prev = Number(selectedItem?.[f.key] || 0);
        if (next !== prev) {
          changedFields[f.key] = next;
          changeLabels.push(`${f.label} ${prev} → ${next}`);
        }
      } else {
        const next = String(fixForm[f.key] ?? '').trim();
        const prev = String(selectedItem?.[f.key] ?? '').trim();
        if (next !== prev) {
          changedFields[f.key] = next;
          changeLabels.push(`${f.label}: ${clip(prev || '-')} → ${clip(next || '-')}`);
        }
      }
    }
    if ((fixForm.billCopy || '') !== (selectedItem?.billCopy || '')) {
      changedFields.billCopy = fixForm.billCopy || '';
      changeLabels.push('Bill Copy updated');
    }
    const finalAmount = 'amount' in changedFields ? changedFields.amount : Number(selectedItem?.amount || 0);
    const finalTds = 'tdsAmount' in changedFields ? changedFields.tdsAmount : Number(selectedItem?.tdsAmount || 0);
    if (finalTds > finalAmount) {
      alert('TDS Amount cannot be greater than Total Amount.');
      return;
    }

    setIsRectifyModalOpen(false);
    setIsSaving(true);
    try {
      let remarksText = resolutionNote ? `Rectified: ${resolutionNote}` : 'Rectified and approved';
      if (changeLabels.length > 0) remarksText += ` | Changed: ${changeLabels.join(', ')}`;
      if (selectedItem?.type === 'Service') {
        await updateService(selectedItem.sheetRowIndex, {
          ...changedFields,
          actual4: nowDateTime(),
          status4: 'Audited',
          remarks4: remarksText
        });
      }
    } catch (err) {
      alert(`Error submitting resolution: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTallyEntry = async (e) => {
    e.preventDefault();
    if (!tallyDate) {
      alert('Please enter tally entry date.');
      return;
    }
    setIsTallyModalOpen(false);
    setIsSaving(true);
    try {
      const remarksText = tallyRemarks 
        ? `Voucher: ${tallyVoucher} (Remarks: ${tallyRemarks})` 
        : (tallyVoucher || 'Tally entry done');
      if (selectedItem?.type === 'Service') {
        await updateService(selectedItem.sheetRowIndex, {
          actual5: formatDateForSubmit(tallyDate),
          status5: 'Completed',
          remarks5: remarksText
        });
      }
    } catch (err) {
      alert(`Error saving tally entry: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div data-sticky-header-region className="sticky top-7 z-20 bg-[#f2f5ec] space-y-4 pb-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Tally Accounting</h1>
          <p className="text-gray-500 text-sm">Perform audits, handle rectification cases, and record tally voucher entries.</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-white p-3 rounded-2xl border-l-4 border-l-amber-500 border border-gray-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Awaiting Audit / Rectification</p>
            <h4 className="text-lg font-bold text-gray-900 mt-0.5">{auditCount + rectifyCount} <span className="text-xs font-normal text-gray-400">entries</span></h4>
          </div>
          <div className="p-2 bg-amber-50 rounded-xl">
            <ShieldAlert className="text-amber-500" size={20} />
          </div>
        </div>
        <div className="bg-white p-3 rounded-2xl border-l-4 border-l-indigo-500 border border-gray-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Ready for Tally Entry</p>
            <h4 className="text-lg font-bold text-gray-900 mt-0.5">{tallyCount} <span className="text-xs font-normal text-gray-400">entries</span></h4>
          </div>
          <div className="p-2 bg-indigo-50 rounded-xl">
            <Database className="text-indigo-500" size={20} />
          </div>
        </div>
        <div className="bg-white p-3 rounded-2xl border-l-4 border-l-emerald-500 border border-gray-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Total Tallied Amount</p>
            <h4 className="text-lg font-bold text-gray-900 mt-0.5">{formatCurrency(totalAmountCompleted)}</h4>
          </div>
          <div className="p-2 bg-emerald-50 rounded-xl">
            <CheckCircle2 className="text-emerald-500" size={20} />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex flex-wrap items-center gap-4">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute left-3 top-1/2 -trangray-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search by reference ID or payee/vendor name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-1.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900 transition-all"
          />
        </div>
        <select
          value={firmFilter}
          onChange={(e) => setFirmFilter(e.target.value)}
          className="px-4 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900 transition-all min-w-[160px]"
        >
          {firmOptions.map(firm => (
            <option key={firm} value={firm}>{firm === 'All' ? 'All Firms' : firm}</option>
          ))}
        </select>
        <button
          onClick={() => fetchData(true)}
          className="p-2 border border-gray-200 bg-white hover:bg-gray-50 text-gray-500 hover:text-gray-800 rounded-xl transition-all shrink-0 cursor-pointer"
          title="Refresh from Sheet"
        >
          <RefreshCw size={16} className={cn(loading && "animate-spin")} />
        </button>
      </div>

      {/* Stages Tab Selector */}
      <div className="flex border-b border-gray-200 gap-1 overflow-x-auto pb-px">
        {visibleTabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "px-4 py-2.5 font-semibold text-sm transition-all border-b-2 flex items-center gap-2.5 whitespace-nowrap cursor-pointer",
              activeTab === tab.id
                ? "border-gray-900 text-gray-900 font-bold"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            )}
          >
            <span>{tab.label}</span>
            <span className={cn(
              "px-2 py-0.5 text-xs font-bold rounded-full",
              activeTab === tab.id ? tab.colorClass : "bg-gray-100 text-gray-600"
            )}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>
      </div>

      {/* Stage Content */}
      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 bg-white rounded-2xl border border-gray-200">
          <Loader2 className="animate-spin text-gray-900" size={32} />
          <p className="text-gray-400 text-sm font-medium">Fetching staging data...</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto" ref={tableScrollRef}>
            <table className="w-full text-left">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {activeTab !== 'completed' && (
                    <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                      Timestamp (Planned)
                    </th>
                  )}
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Offer No.</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Service No.</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Firm Name</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Checker</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Total Amount</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">TDS</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Net Amount</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Vendor</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[180px]">Description</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Location</th>
                  {(activeTab === 'tally' || activeTab === 'completed') ? (
                    <>
                      <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-amber-600 uppercase tracking-wider min-w-[180px]">Audit Remark</th>
                      <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-rose-600 uppercase tracking-wider min-w-[180px]">Rectify Remark</th>
                    </>
                  ) : (
                    <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Remark</th>
                  )}
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Bill No.</th>
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Bill Copy</th>
                  {activeTab === 'rectify' && (
                    <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Rectification Reason</th>
                  )}
                  {activeTab === 'completed' && (
                    <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Voucher No.</th>
                  )}
                  {activeTab === 'completed' && (
                    <>
                      <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Timestamp (Planned)</th>
                      <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Timestamp (Actual)</th>
                    </>
                  )}
                  <th className="px-3 py-2.5 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {pagination.pageItems.map((item, index) => {
                  const displayDate = computePlannedDate('tally', item);
                  return (
                  <tr key={`tally-stage-${item.type}-${item.sheetRowIndex}-${index}`} className="hover:bg-gray-50/70 transition-colors">
                    {activeTab !== 'completed' && (
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {displayDate ? (
                          <span className="text-xs font-semibold px-2.5 py-1 rounded-full border text-indigo-700 bg-indigo-50 border-indigo-100">
                            {displayDate}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-sm font-semibold text-gray-600">{item.offerNo || '—'}</td>
                    <td className="px-3 py-2.5 text-sm font-bold text-gray-900">{item.id}</td>
                    <td className="px-3 py-2.5 text-sm text-gray-600 font-medium">{item.firmName || '—'}</td>
                    <td className="px-3 py-2.5 text-sm text-gray-600">{item.checker || '—'}</td>
                    <td className="px-3 py-2.5 text-sm font-bold text-gray-900">{formatCurrency(item.amount)}</td>
                    <td className="px-3 py-2.5 text-sm text-rose-600 font-semibold">
                      {item.tdsAmount ? `- ${formatCurrency(item.tdsAmount)}` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-sm font-bold text-emerald-700">{formatCurrency(item.netAmount)}</td>
                    <td className="px-3 py-2.5 text-sm text-gray-800 font-medium">{item.vendor || '—'}</td>
                     <td className="px-3 py-2.5 text-sm text-gray-600 min-w-[200px] max-w-[260px] whitespace-normal break-words" title={item.description || ''}>{item.description || '—'}</td>
                    <td className="px-3 py-2.5 text-sm text-gray-600">{item.location || '—'}</td>
                    <td className="px-3 py-2.5 text-sm text-gray-600 min-w-[160px] max-w-[220px] whitespace-normal break-words align-top">
                        {(activeTab === 'tally' || activeTab === 'completed')
                          ? (item.remarks3
                              ? <span className="text-xs text-gray-700 italic break-words whitespace-pre-wrap">{item.remarks3}</span>
                              : <span className="text-xs text-gray-300">—</span>)
                          : <span title={item.remark || item.remarks}>{item.remark || item.remarks || '—'}</span>
                        }
                      </td>
                      {(activeTab === 'tally' || activeTab === 'completed') && (
                        <td className="px-3 py-2.5 text-sm min-w-[160px] max-w-[220px] whitespace-normal break-words align-top">
                          {item.remarks4
                            ? <span className="text-xs text-gray-700 italic break-words whitespace-pre-wrap">{item.remarks4}</span>
                            : <span className="text-xs text-gray-300">—</span>}
                        </td>
                      )}
                    <td className="px-3 py-2.5">
                      <span className={cn(
                        "px-2.5 py-1 text-xs font-semibold rounded-full",
                        item.status === 'Completed'       ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' :
                        item.status === 'Payment Pending' ? 'bg-rose-100 text-rose-700 border border-rose-200' :
                        item.status === 'Bill Received'   ? 'bg-indigo-100 text-indigo-700 border border-indigo-200' :
                        item.status === 'Tally Pending'   ? 'bg-purple-100 text-purple-700 border border-purple-200' :
                        'bg-gray-100 text-gray-700 border border-gray-200'
                      )}>
                        {item.status || '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-sm text-gray-700 font-medium">{item.billNo || '—'}</td>
                    <td className="px-3 py-2.5">
                      {item.billCopy ? (
                        <a href={getDriveViewUrl(item.billCopy)} target="_blank" rel="noreferrer"
                          className="flex items-center gap-1.5 text-xs font-bold text-gray-700 hover:text-gray-900 transition-colors">
                          <Eye size={13} /><span>View</span>
                        </a>
                      ) : <span className="text-xs text-gray-400">—</span>}
                    </td>

                    {activeTab === 'rectify' && (
                      <td className="px-3 py-2.5 text-xs font-semibold text-rose-600 min-w-[220px] max-w-xs whitespace-normal">
                        <div className="flex items-start gap-1">
                          <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                          <span className="min-w-0 break-words whitespace-pre-wrap">{item.auditRemarks || 'Needs corrections'}</span>
                        </div>
                      </td>
                    )}
                    {activeTab === 'completed' && (
                      <td className="px-3 py-2.5 text-sm font-bold text-gray-700">
                        {item.tallyVoucher || <span className="text-gray-300 italic text-xs">N/A</span>}
                      </td>
                    )}
                    {activeTab === 'completed' && (
                      <>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {computePlannedDate('tally', item) ? (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full border text-indigo-700 bg-indigo-50 border-indigo-100">
                              {computePlannedDate('tally', item)}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {formatDate(item.actual5 || item.actual4 || item.actual3 || item.actual2 || item.actual1 || item.timestamp) ? (
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full border text-emerald-700 bg-emerald-50 border-emerald-100">
                              {formatDate(item.actual5 || item.actual4 || item.actual3 || item.actual2 || item.actual1 || item.timestamp)}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                      </>
                    )}

                    <td className="px-3 py-2.5 text-right">
                      {activeTab !== 'completed' && !isFirmActive(item.firmName) && (
                        <span className="text-xs text-gray-400 font-medium whitespace-nowrap" title="This firm has been removed from master data">Inactive firm</span>
                      )}
                      {isFirmActive(item.firmName) && activeTab === 'audit' && (
                        <button onClick={() => openAuditModal(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-lg text-xs font-bold transition-all cursor-pointer">
                          <ShieldAlert size={13} /><span>Verify Audit</span>
                        </button>
                      )}
                      {isFirmActive(item.firmName) && activeTab === 'rectify' && (
                        <button onClick={() => openRectifyModal(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition-all cursor-pointer">
                          <CheckSquare size={13} /><span>Resolve</span>
                        </button>
                      )}
                      {isFirmActive(item.firmName) && activeTab === 'tally' && (
                        <button onClick={() => openTallyModal(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition-all cursor-pointer">
                          <BookOpen size={13} /><span>Enter Tally</span>
                        </button>
                      )}
                      {activeTab === 'completed' && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-600 font-bold px-2 py-1">
                          <CheckCircle2 size={13} /><span>Tallied</span>
                        </span>
                      )}
                    </td>
                  </tr>
                  );
                })}

                {activeTabItems.length === 0 && (
                  <tr>
                    <td colSpan={activeTab === 'completed' ? 23 : 22}className="px-6 py-12 text-center text-gray-400 text-sm">
                      <div className="flex flex-col items-center gap-2">
                        <Database className="text-gray-300" size={32} />
                        <p className="font-semibold text-gray-400">No records found in this stage.</p>
                        <p className="text-xs text-gray-300">Entries mapped to '{activeTab}' are currently empty.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination pagination={pagination} />
        </div>
      )}

      {/* 1. AUDIT ACTION MODAL */}
      {isAuditModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-gray-100">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-800 flex items-center gap-1.5">
                  <ShieldAlert className="text-amber-500" size={18} />
                  <span>Audit Review: {selectedItem.id}</span>
                </h3>
                <p className="text-[10px] text-gray-400 mt-0.5">Prefilled details. Mark as Done or Not Done.</p>
              </div>
              <button 
                disabled={isSaving}
                onClick={() => setIsAuditModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Info grid */}
              <div className="grid grid-cols-2 gap-3 bg-gray-50 p-4 rounded-xl border border-gray-100 text-xs">
                <div>
                  <span className="text-gray-400 font-bold block uppercase">Payee / Vendor</span>
                  <span className="text-gray-800 font-bold block mt-0.5">{selectedItem.paidTo}</span>
                </div>
                <div>
                  <span className="text-gray-400 font-bold block uppercase">Transaction Type</span>
                  <span className="text-gray-800 font-bold block mt-0.5">{selectedItem.type}</span>
                </div>
                <div>
                  <span className="text-gray-400 font-bold block uppercase">Net Payable</span>
                  <span className="text-emerald-700 font-bold text-sm block mt-0.5">{formatCurrency(selectedItem.netAmount)}</span>
                </div>
                <div>
                  <span className="text-gray-400 font-bold block uppercase">TDS Deducted</span>
                  <span className="text-rose-600 font-semibold block mt-0.5">{selectedItem.tdsAmount ? formatCurrency(selectedItem.tdsAmount) : 'Nil'}</span>
                </div>
                <div className="col-span-2 border-t border-gray-200/50 pt-2">
                  <span className="text-gray-400 font-bold block uppercase">Description / Purpose</span>
                  <span className="text-gray-700 font-medium block mt-0.5">{selectedItem.description || selectedItem.remarks || '—'}</span>
                </div>
              </div>

              {/* Shared copy files links */}
              {(selectedItem.billCopy || selectedItem.billImage || selectedItem.paymentProof) && (
                <div className="space-y-1.5 p-3.5 bg-blue-50/50 border border-blue-100/60 rounded-xl text-xs">
                  <span className="text-gray-500 font-bold block uppercase">Uploaded Attachments</span>
                  <div className="space-y-1 mt-1">
                    {(selectedItem.billCopy || selectedItem.billImage) && (
                      <a 
                        href={getDriveViewUrl(selectedItem.billCopy || selectedItem.billImage)} 
                        target="_blank" 
                        rel="noreferrer" 
                        className="text-gray-700 hover:text-gray-900 font-bold flex items-center gap-1"
                      >
                        <Eye size={12} />
                        <span>View Bill Copy Attachment</span>
                        <ExternalLink size={10} />
                      </a>
                    )}
                    {selectedItem.paymentProof && (
                      <a 
                        href={getDriveViewUrl(selectedItem.paymentProof)} 
                        target="_blank" 
                        rel="noreferrer" 
                        className="text-gray-700 hover:text-gray-900 font-bold flex items-center gap-1"
                      >
                        <Eye size={12} />
                        <span>View Payment Proof copy</span>
                        <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Rectification Input toggle */}
              {showRectificationInput ? (
                <div className="space-y-2 border-t border-gray-100 pt-3">
                  <label className="text-xs font-bold text-rose-600 uppercase flex items-center gap-1">
                    <AlertTriangle size={13} />
                    <span>Reason for Rectification (Required)</span>
                  </label>
                  <textarea
                    disabled={isSaving}
                    rows={3}
                    placeholder="Enter what needs to be changed or fixed (e.g. TDS rate wrong, Bill copy illegible)..."
                    value={rectificationReason}
                    onChange={(e) => setRectificationReason(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  />
                  
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => setShowRectificationInput(false)}
                      className="px-3 py-1.5 border border-gray-200 rounded-lg text-gray-500 text-xs font-semibold hover:bg-gray-50"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={isSaving || !rectificationReason.trim()}
                      onClick={() => handleAuditSubmit('Rectify', rectificationReason)}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-md disabled:opacity-50"
                    >
                      Confirm Reject & Rectify
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5 border-t border-gray-100 pt-3">
                    <label className="text-xs font-bold text-gray-700 uppercase">Remarks / Audit Notes</label>
                    <textarea
                      disabled={isSaving}
                      rows={2}
                      placeholder="Add any audit observations or approval notes..."
                      value={auditRemarks}
                      onChange={(e) => setAuditRemarks(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-gray-900/20 focus:outline-none"
                    />
                  </div>
                  {!viewOnly && (
                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => setShowRectificationInput(true)}
                        className="flex-1 flex items-center justify-center gap-1 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-sm font-semibold transition-all"
                      >
                        <AlertTriangle size={15} />
                        <span>Reject (Not Done)</span>
                      </button>
                      
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleAuditSubmit('Audited', auditRemarks)}
                        className="flex-1 flex items-center justify-center gap-1 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold transition-all shadow-md shadow-emerald-600/10"
                      >
                        <ShieldCheck size={15} />
                        <span>Approve (Done)</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. RECTIFY SUBMIT RESOLUTION MODAL */}
      {isRectifyModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-100">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-800 flex items-center gap-1.5">
                  <CheckSquare className="text-rose-500" size={18} />
                  <span>Resolve Rectification: {selectedItem.id}</span>
                </h3>
                <p className="text-[10px] text-gray-400 mt-0.5">Fix issue and mark as rectified</p>
              </div>
              <button 
                disabled={isSaving}
                onClick={() => setIsRectifyModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleRectifySubmit} className="p-6 space-y-4">
              {/* Display Rectification comments */}
              <div className="bg-rose-50 border border-rose-100 rounded-xl p-4 text-xs text-rose-800 space-y-1">
                <span className="font-bold uppercase tracking-wider block flex items-center gap-1">
                  <AlertTriangle size={12} />
                  Audit Query / Rectification Instructions:
                </span>
                <p className="font-semibold text-rose-900 mt-1 italic">
                  "{selectedItem.auditRemarks || 'Details need verification.'}"
                </p>
              </div>

              {/* Prefilled Display */}
              <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 p-3.5 border border-gray-100 rounded-xl">
                <div>
                  <span className="text-gray-400 block font-bold uppercase">Payee:</span>
                  <span className="text-gray-800 block font-bold">{selectedItem.paidTo}</span>
                </div>
                <div>
                  <span className="text-gray-400 block font-bold uppercase">Net Amount:</span>
                  <span className="text-emerald-700 block font-bold">{formatCurrency(selectedItem.netAmount)}</span>
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowFixDetails(v => !v)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 uppercase tracking-wider"
                >
                  <span>Fix Details (optional)</span>
                  <span className="text-gray-400">{showFixDetails ? 'Hide' : 'Show'}</span>
                </button>
                {showFixDetails && (
                  <div className="p-3.5 space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-gray-500 uppercase">Bill Copy</label>
                      <input
                        ref={fixFileInputRef}
                        type="file"
                        accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                        className="hidden"
                        onChange={(e) => handleFixFileUpload(e.target.files?.[0])}
                      />
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          disabled={isSaving || fixUploading || viewOnly}
                          onClick={() => fixFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-50 rounded-lg text-xs font-semibold text-gray-700 disabled:opacity-50"
                        >
                          {fixUploading ? <Loader2 className="animate-spin" size={13} /> : <Upload size={13} />}
                          <span>{fixUploading ? 'Uploading...' : 'Upload new bill'}</span>
                        </button>
                        {fixFileName && <span className="text-xs text-emerald-700 font-semibold">New: {fixFileName}</span>}
                        {fixForm.billCopy && (
                          <a href={getDriveViewUrl(fixForm.billCopy)} target="_blank" rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline font-semibold">
                            <ExternalLink size={12} /><span>View current</span>
                          </a>
                        )}
                      </div>
                      {fixUploadError && <p className="text-xs text-rose-600 font-semibold">{fixUploadError}</p>}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {FIX_FIELDS.map(f => (
                        <div key={f.key} className={cn('space-y-1', f.wide && 'col-span-2')}>
                          <label className="text-[10px] font-bold text-gray-500 uppercase">{f.label}</label>
                          <input
                            type={f.kind === 'number' ? 'number' : 'text'}
                            min={f.kind === 'number' ? 0 : undefined}
                            step={f.kind === 'number' ? 'any' : undefined}
                            disabled={isSaving || viewOnly}
                            value={fixForm[f.key]}
                            onChange={(e) => setFixForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                            className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-rose-500 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-gray-400">
                      Net Amount after fix: <span className="font-bold text-emerald-700">{formatCurrency((Number(fixForm.amount) || 0) - (Number(fixForm.tdsAmount) || 0))}</span>
                    </p>
                  </div>
                )}
              </div>

              {/* Resolution Notes Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Resolution Notes / Action Taken</label>
                <textarea
                  disabled={isSaving}
                  rows={2}
                  placeholder="e.g. Corrected TDS deduction in sheet / bill re-uploaded..."
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-rose-500 focus:outline-none"
                />
              </div>

              {/* Action buttons */}
              <div className="pt-4 border-t border-gray-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsRectifyModalOpen(false)}
                  className="px-4 py-2.5 border border-gray-200 rounded-xl text-gray-600 text-sm hover:bg-gray-50 font-semibold"
                >
                  Cancel
                </button>
                {!viewOnly && (
                  <button
                    type="submit"
                    disabled={isSaving || fixUploading}
                    className="flex items-center gap-2 px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-sm font-semibold shadow-lg shadow-rose-600/10 disabled:opacity-60"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="animate-spin" size={16} />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      <>
                        <CheckSquare size={16} />
                        <span>Confirm Done (Send to Tally)</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. TALLY ENTRY MODAL (VOUCHER NO & DATE ENTRY) */}
      {isTallyModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-gray-100">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-800 flex items-center gap-1.5">
                  <BookOpen className="text-indigo-600" size={18} />
                  <span>Record Tally Entry</span>
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">{selectedItem.id} — {selectedItem.paidTo}</p>
              </div>
              <button 
                disabled={isSaving}
                onClick={() => setIsTallyModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleTallyEntry} className="p-6 space-y-4">
              {/* Summary */}
              <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-100 space-y-2">
                <div className="grid grid-cols-2 gap-y-1.5 text-xs">
                  <span className="text-gray-500">Paid To:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedItem.paidTo}</span>
                  <span className="text-gray-500">Bill Amount:</span>
                  <span className="font-bold text-gray-800 text-right">{formatCurrency(selectedItem.amount)}</span>
                  <span className="text-gray-500">TDS:</span>
                  <span className="font-bold text-rose-600 text-right">- {formatCurrency(selectedItem.tdsAmount || 0)}</span>
                  <span className="text-gray-700 font-bold border-t border-indigo-200 pt-1">Net Amount:</span>
                  <span className="font-bold text-emerald-700 text-right border-t border-indigo-200 pt-1">{formatCurrency(selectedItem.netAmount)}</span>
                </div>
              </div>

              {/* Display Audit & Rectify Remarks History */}
              {selectedItem.type === 'Service' && (selectedItem.remarks3 || selectedItem.remarks4) && (
                <div className="bg-gray-50 border border-gray-200/60 rounded-xl p-3 text-xs space-y-2">
                  <span className="font-bold text-gray-500 uppercase tracking-wider block">Remarks History</span>
                  {selectedItem.remarks3 && (
                    <div className="border-b border-gray-200/40 pb-1">
                      <span className="font-semibold text-gray-400 block">Audit Stage Remarks:</span>
                      <p className="text-gray-700 italic font-medium mt-0.5">"{selectedItem.remarks3}"</p>
                    </div>
                  )}
                  {selectedItem.remarks4 && (
                    <div>
                      <span className="font-semibold text-gray-400 block">Rectify Stage Remarks:</span>
                      <p className="text-gray-700 italic font-medium mt-0.5">"{selectedItem.remarks4}"</p>
                    </div>
                  )}
                </div>
              )}

              {selectedItem.type === 'Utility' && selectedItem.remarks && (
                <div className="bg-gray-50 border border-gray-200/60 rounded-xl p-3 text-xs space-y-1">
                  <span className="font-bold text-gray-500 uppercase tracking-wider block">Remarks History</span>
                  <div>
                    <span className="font-semibold text-gray-400 block">Remarks:</span>
                    <p className="text-gray-700 italic font-medium mt-0.5">"{selectedItem.remarks}"</p>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Tally Entry Date *</label>
                <input
                  type="date"
                  value={tallyDate}
                  onChange={(e) => setTallyDate(e.target.value)}
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none font-semibold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Tally Voucher No. / Reference</label>
                <input
                  type="text"
                  placeholder="e.g. VCH/2026/1234"
                  value={tallyVoucher}
                  onChange={(e) => setTallyVoucher(e.target.value)}
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Remarks / Accounting Notes</label>
                <textarea
                  disabled={isSaving}
                  rows={2}
                  placeholder="Add any internal remarks or notes..."
                  value={tallyRemarks}
                  onChange={(e) => setTallyRemarks(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsTallyModalOpen(false)}
                  className="px-4 py-2.5 border border-gray-200 rounded-xl text-gray-600 text-sm hover:bg-gray-50 font-semibold"
                >
                  Cancel
                </button>
                {!viewOnly && (
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-lg shadow-indigo-600/10"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="animate-spin" size={16} />
                        <span>Recording...</span>
                      </>
                    ) : (
                      <>
                        <BookOpen size={16} />
                        <span>Mark as Completed</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Tally;
