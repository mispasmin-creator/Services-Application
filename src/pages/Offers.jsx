import React, { useState, useRef, useEffect } from 'react';
import Pagination from '../components/ui/Pagination';
import { usePagination } from '../lib/usePagination';
import {
  Plus, Search, CheckCircle2,
  ArrowRight, Loader2, AlertCircle, X,
  FileText, Upload, Paperclip, ExternalLink, RefreshCw
} from 'lucide-react';
import useDataStore from '../store/useDataStore';
import { cn, formatCurrency, uploadFileToDrive, nowDateTime, getDriveViewUrl, formatDate } from '../lib/utils';
import useAuthStore from '../store/useAuthStore';
import { getAllowedTabs, isViewOnly } from '../lib/permissions';
import useStickyTableHead from '../hooks/useStickyTableHead';
import { computePlannedDate } from '../lib/tatUtils';

const Offers = () => {
  const { user: currentUser } = useAuthStore();
  const viewOnly = isViewOnly(currentUser);
  const { offers, allOffers, services, loading, addOffer, updateOffer, addService, firms, isFirmActive, serviceLocations, fetchData, getNextServiceId: getNextServiceIdGlobal } = useDataStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [firmFilter, setFirmFilter] = useState('');
  const tableScrollRef = useRef(null);
  useStickyTableHead(tableScrollRef);

  // Re-render when TAT extra days change

  useEffect(() => {
    if (!serviceLocations || serviceLocations.length === 0) {
      fetchData();
    }
  }, [fetchData, serviceLocations]);

  const masterFirms = firms || [];

  const getAllowedFirms = () => {
    if (!currentUser) return [];
    if (currentUser.role?.toLowerCase() === 'admin') return masterFirms;
    const userFirms = currentUser.firmName ? currentUser.firmName.split(',').map(f => f.trim()) : [];
    if (userFirms.map(f => f.toLowerCase()).includes('all') || userFirms.map(f => f.toLowerCase()).includes('all firms')) {
      return masterFirms;
    }
    return masterFirms.filter(firm => 
      userFirms.some(uf => uf.toLowerCase() === firm.toLowerCase())
    );
  };

  const allowedFirms = getAllowedFirms();
  const [activeTab, setActiveTab] = useState('active'); // active, history
  const isSubmittingRef = useRef(false);

  // Create Offer Modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [newOffer, setNewOffer] = useState({
    id: '',
    firmName: 'All',
    vendor: '',
    description: '',
    location: '',
    amount: '',
    isOffer: 'Yes',
    offerCopy: '',
    timestamp: nowDateTime()
  });

  // File upload state
  const [uploadedFile, setUploadedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef(null);

  // Handle file upload to ImgBB
  const handleFileUpload = async (file) => {
    if (!file) return;
    const maxSize = 10 * 1024 * 1024; // 10MB
    if (file.size > maxSize) {
      setUploadError('File too large. Max 10MB allowed.');
      return;
    }
    setIsUploading(true);
    setUploadError('');
    try {
      const fileUrl = await uploadFileToDrive(file);
      setUploadedFile({ name: file.name, url: fileUrl });
      setNewOffer(prev => ({ ...prev, offerCopy: fileUrl }));
    } catch (err) {
      setUploadError('Upload error: ' + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  // Helper: auto generate next Offer No. for a given firm (Tarika 2: Firm-wise unique sequence)
  const getNextOfferId = (targetFirm) => {
    const firmToCheck = targetFirm !== undefined ? targetFirm : newOffer.firmName;
    const offersPool = (allOffers && allOffers.length > 0) ? allOffers : offers;
    const ids = offersPool
      .filter(o => {
        if (!firmToCheck || firmToCheck.toLowerCase() === 'all') return true;
        return (o.firmName || '').trim().toLowerCase() === firmToCheck.trim().toLowerCase();
      })
      .map(o => {
        const match = o.id?.match(/OFF-(\d+)/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(id => !isNaN(id) && id > 0);
    const maxId = ids.length > 0 ? Math.max(...ids) : 0;
    return `OFF-${String(maxId + 1).padStart(3, '0')}`;
  };

  // Helper: auto generate next Service No. uniquely across all firms from Google Sheet
  const getNextServiceId = () => {
    if (typeof getNextServiceIdGlobal === 'function') {
      return getNextServiceIdGlobal();
    }
    const ids = services
      .map(s => {
        const match = s.id?.match(/SRV-(\d+)/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(id => !isNaN(id));
    const maxId = ids.length > 0 ? Math.max(...ids) : 0;
    return `SRV-${String(maxId + 1).padStart(3, '0')}`;
  };

  // Convert to Service Modal state
  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [selectedOfferForConvert, setSelectedOfferForConvert] = useState(null);
  const [convertFields, setConvertFields] = useState({
    serviceNo: '',
    checker: '',
    tdsAmount: '0',
    remark: '',
    vendor: '',
    firmName: 'All',
    description: '',
    location: '',
    amount: ''
  });

  // Handle Create Offer Submit
  const handleCreateOffer = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving) return;

    if (!newOffer.vendor?.trim() || !newOffer.description?.trim() || !newOffer.location || !newOffer.amount) {
      const msg = 'Kripya sabhi zaroori fields bharein: Vendor Name, Work Description, Service Location aur Amount.';
      setSaveError(msg);
      alert(msg);
      return;
    }

    isSubmittingRef.current = true;
    const autoId = newOffer.id || getNextOfferId(newOffer.firmName);
    setIsSaving(true);
    setSaveError('');
    try {
      const res = await addOffer({
        id: autoId,
        firmName: newOffer.firmName,
        vendor: newOffer.vendor.trim(),
        description: newOffer.description.trim(),
        location: newOffer.location,
        amount: parseFloat(newOffer.amount),
        isOffer: newOffer.isOffer,
        offerCopy: newOffer.isOffer === 'Yes' ? newOffer.offerCopy : '',
        timestamp: nowDateTime(),
        createdAt: nowDateTime()
      });

      if (res && res.success !== false) {
        setIsCreateModalOpen(false);
        setUploadedFile(null);
        setUploadError('');
        setNewOffer({
          id: '',
          firmName: 'All',
          vendor: '',
          description: '',
          location: '',
          amount: '',
          isOffer: 'Yes',
          offerCopy: '',
          timestamp: nowDateTime()
        });
        if (fileInputRef.current) fileInputRef.current.value = '';
        alert(`Offer ${autoId} successfully create ho gaya hai!`);
      } else {
        const errMsg = res?.message || res?.error || 'Failed to save offer.';
        setSaveError(errMsg);
        alert('Error: ' + errMsg);
      }
    } catch (err) {
      setSaveError(err.message || 'Error occurred.');
      alert('Error occurred: ' + err.message);
    } finally {
      setIsSaving(false);
      isSubmittingRef.current = false;
    }
  };

  // Handle Approve Offer
  const handleApproveOffer = async (offer) => {
    if (!window.confirm(`Are you sure you want to approve Offer ${offer.id}?`)) return;
    try {
      await updateOffer(offer.sheetRowIndex, { status: 'Approved' });
      alert('Offer approved successfully!');
    } catch (err) {
      alert(`Error approving offer: ${err.message}`);
    }
  };

  // Handle Open Convert Modal
  const openConvertModal = (offer) => {
    setSelectedOfferForConvert(offer);
    const autoId = getNextServiceId();
    const defaultAmount = (offer.outstanding !== undefined && offer.outstanding !== null && offer.outstanding > 0)
      ? offer.outstanding
      : (offer.amount !== undefined && offer.amount !== null ? offer.amount : '');

    setConvertFields({
      serviceNo: autoId,
      checker: 'Ea Pmmpl',
      tdsAmount: '0',
      tdsPercent: '',
      remark: '',
      vendor: offer.vendor || '',
      firmName: offer.firmName || 'All',
      description: offer.description || '',
      location: offer.location || '',
      amount: defaultAmount !== '' ? String(defaultAmount) : ''
    });
    setIsConvertModalOpen(true);
  };

  // Handle Convert to Service Submit
  const handleConvertSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSaving) return;

    if (!convertFields.serviceNo || !convertFields.checker || !convertFields.vendor || !convertFields.description || !convertFields.location || !convertFields.amount) {
      alert('Please fill in all required fields.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSaving(true);
    try {
      // 1. Create service record
      const serviceRes = await addService({
        offerNo: selectedOfferForConvert.id,
        id: convertFields.serviceNo,
        firmName: selectedOfferForConvert.firmName || convertFields.firmName,
        checker: convertFields.checker,
        amount: parseFloat(convertFields.amount),
        tdsAmount: parseFloat(convertFields.tdsAmount) || 0,
        remark: convertFields.remark,
        vendor: convertFields.vendor,
        description: convertFields.description,
        location: convertFields.location
      });

      if (serviceRes.success) {
        // addService already calls fetchData() which auto-refreshes OFFER status from sheet formulas
        // No need to call updateOffer — OFFER sheet should not be touched during service creation
        setIsConvertModalOpen(false);
        alert(`Successfully Completed Offer ${selectedOfferForConvert.id} to Service ${convertFields.serviceNo}!`);
      } else {
        alert(`Failed to create service: ${serviceRes.message}`);
      }
    } catch (err) {
      alert(`Error converting to service: ${err.message}`);
    } finally {
      setIsSaving(false);
      isSubmittingRef.current = false;
    }
  };

  const isDone = (o) => {
    if (!o) return false;
    const status = String(typeof o === 'object' ? (o.status || '') : o).trim().toLowerCase();
    if (['complete', 'completed', 'converted'].includes(status)) return true;
    if (typeof o === 'object') {
      if (o.amount > 0 && o.outstanding !== undefined && o.outstanding !== null && Number(o.outstanding) <= 0 && Number(o.amountPaid) > 0) return true;
    }
    return false;
  };

  // Filter offers
  const filteredOffers = offers.filter(o => {
    if (activeTab === 'active') {
      if (isDone(o)) return false;
    } else if (activeTab === 'history') {
      if (!isDone(o)) return false;
    }

    // Firm filter
    if (firmFilter && (o.firmName || '').toLowerCase() !== firmFilter.toLowerCase()) return false;

    // Search filter
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        o.id.toLowerCase().includes(q) ||
        o.vendor.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q)
      );
    }
    return true;
  });
  const pagination = usePagination(filteredOffers, `${activeTab}|${searchTerm}|${firmFilter}`);

  const offersTabsConfig = [
    { id: 'active', label: 'Active Offers', count: offers.filter(o => !isDone(o)).length, colorClass: 'bg-blue-100 text-blue-800' },
    { id: 'history', label: 'History', count: offers.filter(o => isDone(o)).length, colorClass: 'bg-emerald-100 text-emerald-800' }
  ];
  const visibleTabs = getAllowedTabs(currentUser, 'Offers', offersTabsConfig);
  const visibleTabIds = visibleTabs.map(t => t.id).join(',');

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabIds, activeTab]);

  return (
    <div className="space-y-4">
      <div data-sticky-header-region className="sticky top-7 z-20 bg-[#f2f5ec] space-y-4 pb-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Offer Management</h1>
          <p className="text-gray-500 text-sm"></p>
        </div>
        {!viewOnly && (
          <button
            onClick={() => {
              const defaultFirm = allowedFirms[0] || 'All';
              setNewOffer({
                id: getNextOfferId(defaultFirm),
                firmName: defaultFirm,
                vendor: '',
                description: '',
                location: '',
                amount: '',
                isOffer: 'Yes',
                offerCopy: '',
                timestamp: nowDateTime()
              });
              setIsCreateModalOpen(true);
            }}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-gray-900 hover:bg-gray-800 text-white rounded-xl transition-all shadow-lg shadow-gray-900/20 active:scale-95 font-medium"
          >
            <Plus size={18} />
            <span>Create New Offer</span>
          </button>
        )}
      </div>

      {/* Tab Selector */}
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
              "px-2.5 py-0.5 text-xs font-bold rounded-full transition-colors",
              activeTab === tab.id ? tab.colorClass : "bg-gray-100 text-gray-600"
            )}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex flex-wrap items-center gap-4">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search by offer no, vendor or location..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-1.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900 transition-all"
          />
        </div>
        <select
          value={firmFilter}
          onChange={(e) => setFirmFilter(e.target.value)}
          className="px-4 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900 transition-all min-w-[140px] cursor-pointer"
        >
          <option value="">All Firms</option>
          {allowedFirms.map((firm, i) => (
            <option key={`firm-${i}`} value={firm}>{firm}</option>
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
      </div>

      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2">
          <Loader2 className="animate-spin text-gray-900" size={32} />
          <p className="text-gray-400 text-sm">Fetching offers...</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto" ref={tableScrollRef}>
            <table className="w-full text-left">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {activeTab !== 'history' && (
                    <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                      Timestamp (Planned)
                    </th>
                  )}
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Offer No</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Firm Name</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Vendor</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Description</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Location</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Amount</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Amount To Be Paid</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Outstanding Amount</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Is There An Offer</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Offer Copy</th>
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider">Status</th>
                  {activeTab === 'history' && (
                    <>
                      <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Timestamp (Planned)</th>
                      <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">Timestamp (Actual)</th>
                    </>
                  )}
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50 text-xs font-bold text-gray-500 uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {pagination.pageItems.map((offer) => (
                  <tr key={offer.sheetRowIndex} className="hover:bg-gray-50 transition-colors group">
                    {activeTab !== 'history' && (
                      <td className="px-3 py-3 text-xs whitespace-nowrap">
                        {computePlannedDate('offers', offer) ? (
                          <span className="px-2.5 py-1 rounded-full font-semibold border text-indigo-700 bg-indigo-50 border-indigo-100">
                            {computePlannedDate('offers', offer)}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-3 text-sm font-bold text-gray-900">{offer.id}</td>
                    <td className="px-3 py-3 text-sm font-medium text-gray-600">{offer.firmName}</td>
                    <td className="px-3 py-3">
                      <span className="text-sm font-semibold text-gray-900">{offer.vendor}</span>
                    </td>
                    <td className="px-3 py-3 text-sm text-gray-600 min-w-[220px] max-w-xs whitespace-normal break-words">{offer.description}</td>
                    <td className="px-3 py-3 text-sm text-gray-600">{offer.location}</td>
                    <td className="px-3 py-3 text-sm font-bold text-gray-900">{formatCurrency(offer.amount)}</td>
                    <td className="px-3 py-3 text-sm font-bold text-gray-900">{formatCurrency(offer.amountPaid)}</td>
                    <td className="px-3 py-3 text-sm font-bold text-gray-900">{formatCurrency(offer.outstanding)}</td>
                    <td className="px-3 py-3">
                      <span className={cn(
                        "px-2.5 py-1 rounded-full text-xs font-bold inline-block",
                        offer.isOffer === 'Yes' ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"
                      )}>
                        {offer.isOffer || '—'}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {offer.offerCopy ? (
                        <a href={getDriveViewUrl(offer.offerCopy)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs font-bold text-gray-700 hover:text-gray-900 transition-colors">
                          <FileText size={14} />
                          <span>View File</span>
                        </a>
                      ) : (
                        <span className="text-xs text-gray-400 font-medium">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className={cn(
                        "px-2.5 py-1 rounded-full text-xs font-bold inline-block text-center min-w-[80px]",
                        offer.status === 'Approved' && "bg-emerald-100 text-emerald-700",
                        offer.status === 'Converted' && "bg-blue-100 text-blue-700",
                        offer.status === 'Pending' && "bg-amber-100 text-amber-700",
                        (offer.status === 'Complete' || offer.status === 'Completed') && "bg-gray-100 text-gray-600",
                        !offer.status && "bg-gray-100 text-gray-400"
                      )}>
                        {offer.status || '—'}
                      </span>
                    </td>
                    {activeTab === 'history' && (
                      <>
                        <td className="px-3 py-3 text-xs whitespace-nowrap">
                          {computePlannedDate('offers', offer) ? (
                            <span className="px-2.5 py-1 rounded-full font-semibold border text-indigo-700 bg-indigo-50 border-indigo-100">
                              {computePlannedDate('offers', offer)}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs whitespace-nowrap">
                          {formatDate(offer.actual1 || offer.timestamp) ? (
                            <span className="px-2.5 py-1 rounded-full font-semibold border text-emerald-700 bg-emerald-50 border-emerald-100">
                              {formatDate(offer.actual1 || offer.timestamp)}
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        {!isDone(offer.status) && !isFirmActive(offer.firmName) && (
                          <span className="text-xs text-gray-400 font-medium px-2 py-1.5" title="This firm has been removed from master data">Inactive firm</span>
                        )}
                        {!isDone(offer.status) && isFirmActive(offer.firmName) && (
                          <button
                            onClick={() => openConvertModal(offer)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-700 hover:bg-gray-200 rounded-lg text-xs font-bold transition-all border border-gray-200"
                          >
                            <ArrowRight size={13} />
                            <span>Review</span>
                          </button>
                        )}
                        {offer.status === 'Converted' && (
                          <span className="text-xs text-gray-400 font-medium px-2 py-1.5">Converted</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredOffers.length === 0 && (
                  <tr>
                    <td colSpan={14} className="px-6 py-10 text-center text-gray-400 text-sm">
                      No offers found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination pagination={pagination} />
        </div>
      )}

      {/* Create New Offer Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden border border-gray-100">
            <div className="px-6 py-4 bg-gray-50/50 border-b border-gray-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-800">Create New Offer</h3>
                <p className="text-xs text-gray-400 mt-0.5">All fields marked with * are required</p>
              </div>
              <button
                disabled={isSaving}
                onClick={() => setIsCreateModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateOffer} className="p-6 space-y-4">
              {saveError && (
                <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-xl border border-red-100">
                  <AlertCircle size={16} />
                  <span>{saveError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Offer No.</label>
                  <input
                    type="text"
                    disabled
                    value={newOffer.id || getNextOfferId(newOffer.firmName)}
                    className="w-full px-4 py-2 bg-gray-100 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 cursor-not-allowed"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Firm Name *</label>
                  <select
                    disabled={isSaving}
                    value={newOffer.firmName}
                    onChange={(e) => {
                      const selectedFirm = e.target.value;
                      setNewOffer({
                        ...newOffer,
                        firmName: selectedFirm,
                        id: getNextOfferId(selectedFirm)
                      });
                    }}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-gray-900/20 focus:border-transparent transition-all"
                  >
                    {currentUser?.role?.toLowerCase() === 'admin' && <option value="All">All</option>}
                    {allowedFirms.map((firm) => (
                      <option key={firm} value={firm}>{firm}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Vendor Name *</label>
                <input
                  disabled={isSaving}
                  type="text"
                  placeholder="Enter vendor name"
                  value={newOffer.vendor}
                  onChange={(e) => setNewOffer({ ...newOffer, vendor: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-gray-900/20 focus:border-transparent transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Work Description *</label>
                <textarea
                  disabled={isSaving}
                  placeholder="Enter work description"
                  value={newOffer.description}
                  onChange={(e) => setNewOffer({ ...newOffer, description: e.target.value })}
                  rows={2}
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-gray-900/20 focus:border-transparent transition-all resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Service Location *</label>
                  <select
                    disabled={isSaving}
                    value={newOffer.location}
                    onChange={(e) => setNewOffer({ ...newOffer, location: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-gray-900/20 focus:border-transparent transition-all"
                  >
                    <option value="">Select location...</option>
                    {[...new Set([...(serviceLocations || []), ...(newOffer.location ? [newOffer.location] : [])])].filter(Boolean).map(loc => (
                      <option key={loc} value={loc}>{loc}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Amount (₹) *</label>
                  <input
                    disabled={isSaving}
                    type="number"
                    placeholder="e.g. 50000"
                    value={newOffer.amount}
                    onChange={(e) => setNewOffer({ ...newOffer, amount: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-gray-900/20 focus:border-transparent transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Is There An Offer? *</label>
                  <select
                    disabled={isSaving}
                    value={newOffer.isOffer}
                    onChange={(e) => setNewOffer({ ...newOffer, isOffer: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-gray-900/20 focus:border-transparent transition-all"
                  >
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                  </select>
                </div>

                {newOffer.isOffer === 'Yes' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-700 uppercase">Offer Copy</label>

                    {/* Hidden file input */}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFileUpload(file);
                      }}
                    />

                    {/* Upload button or preview */}
                    {uploadedFile ? (
                      <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl">
                        <Paperclip size={14} className="text-emerald-600 shrink-0" />
                        <span className="text-xs text-emerald-700 font-semibold truncate flex-1">{uploadedFile.name}</span>
                        <a href={getDriveViewUrl(uploadedFile.url)} target="_blank" rel="noreferrer" className="text-emerald-600 hover:text-emerald-800">
                          <ExternalLink size={12} />
                        </a>
                        <button type="button" onClick={() => { setUploadedFile(null); setNewOffer(prev => ({ ...prev, offerCopy: '' })); if (fileInputRef.current) fileInputRef.current.value = ''; }} className="text-gray-400 hover:text-red-500">
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isSaving || isUploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-gray-50 border-2 border-dashed border-gray-300 hover:border-gray-400 hover:bg-gray-50 rounded-xl text-sm text-gray-500 hover:text-gray-900 transition-all"
                      >
                        {isUploading ? (
                          <>
                            <Loader2 size={15} className="animate-spin" />
                            <span className="text-xs font-medium">Uploading...</span>
                          </>
                        ) : (
                          <>
                            <Upload size={15} />
                            <span className="text-xs font-medium">Click to upload file</span>
                          </>
                        )}
                      </button>
                    )}

                    {uploadError && (
                      <p className="text-[10px] text-red-500 font-medium mt-1">{uploadError}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 border border-gray-200 rounded-xl text-gray-700 text-sm hover:bg-gray-50 font-semibold transition-all"
                >
                  Cancel
                </button>
                {!viewOnly && (
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex items-center gap-2 px-5 py-2.5 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-gray-900/10"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="animate-spin" size={16} />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <span>Create Offer</span>
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Convert to Service Modal */}
      {isConvertModalOpen && selectedOfferForConvert && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden border border-gray-100">
            <div className="px-6 py-4 bg-gray-50/50 border-b border-gray-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-800">Review Offer to Service</h3>
              </div>
              <button
                disabled={isSaving}
                onClick={() => setIsConvertModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1 hover:bg-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConvertSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Offer Ref No.</label>
                  <select
                    disabled={true}
                    value={selectedOfferForConvert.id}
                    className="w-full px-4 py-2 bg-gray-100 border border-gray-200 rounded-xl text-sm text-gray-500 cursor-not-allowed"
                  >
                    <option value={selectedOfferForConvert.id}>
                      {selectedOfferForConvert.id} - {selectedOfferForConvert.vendor}
                    </option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Firm Name *</label>
                  <select
                    disabled={isSaving}
                    value={convertFields.firmName}
                    onChange={(e) => setConvertFields({ ...convertFields, firmName: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                  >
                    {currentUser?.role?.toLowerCase() === 'admin' && <option value="All">All</option>}
                    {allowedFirms.map((firm) => (
                      <option key={firm} value={firm}>{firm}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Service Checker *</label>
                  <select
                    disabled={isSaving}
                    value={convertFields.checker}
                    onChange={(e) =>
                      setConvertFields({
                        ...convertFields,
                        checker: e.target.value,
                      })
                    }
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                  >
                    <option value="Ea Pmmpl">Ea Pmmpl</option>
                    <option value="Ea Rkl">Ea Rkl</option>
                    <option value="Ea Refrasynth">Ea Refrasynth</option>
                    <option value="Ea Purab">Ea Purab</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Vendor Name *</label>
                  <input
                    disabled={isSaving}
                    type="text"
                    placeholder="Enter vendor name"
                    value={convertFields.vendor}
                    onChange={(e) => setConvertFields({ ...convertFields, vendor: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Service Location *</label>
                  <select
                    disabled={isSaving}
                    value={convertFields.location}
                    onChange={(e) => setConvertFields({ ...convertFields, location: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                  >
                    <option value="">Select location...</option>
                    {[...new Set([...(serviceLocations || []), ...(convertFields.location ? [convertFields.location] : [])])].filter(Boolean).map(loc => (
                      <option key={loc} value={loc}>{loc}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">Amount (₹) *</label>
                  <input
                    disabled={isSaving}
                    type="number"
                    placeholder="Enter amount"
                    value={convertFields.amount}
                    onChange={(e) => {
                      const newAmt = e.target.value;
                      const pct = convertFields.tdsPercent;
                      let newTds = convertFields.tdsAmount;
                      if (pct !== undefined && pct !== '') {
                        const tot = parseFloat(newAmt) || 0;
                        newTds = String((tot * parseFloat(pct)) / 100);
                      }
                      setConvertFields({ ...convertFields, amount: newAmt, tdsAmount: newTds });
                    }}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">TDS Deduction %</label>
                  <input
                    disabled={isSaving}
                    type="number"
                    step="any"
                    placeholder="e.g. 2"
                    value={convertFields.tdsPercent || ''}
                    onChange={(e) => {
                      const pct = e.target.value;
                      const tot = parseFloat(convertFields.amount) || 0;
                      const calculated = pct !== '' ? String((tot * parseFloat(pct)) / 100) : '0';
                      setConvertFields({
                        ...convertFields,
                        tdsPercent: pct,
                        tdsAmount: calculated
                      });
                    }}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-700 uppercase">TDS Deduction Amount (₹)</label>
                  <input
                    disabled={isSaving}
                    type="number"
                    step="any"
                    placeholder="Enter TDS amount"
                    value={convertFields.tdsAmount}
                    onChange={(e) => setConvertFields({ ...convertFields, tdsAmount: e.target.value, tdsPercent: '' })}
                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Work Description *</label>
                <textarea
                  disabled={isSaving}
                  placeholder="Enter work description"
                  value={convertFields.description}
                  onChange={(e) => setConvertFields({ ...convertFields, description: e.target.value })}
                  rows={2}
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase">Remarks</label>
                <input
                  disabled={isSaving}
                  type="text"
                  placeholder="Any remarks..."
                  value={convertFields.remark}
                  onChange={(e) => setConvertFields({ ...convertFields, remark: e.target.value })}
                  className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                />
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsConvertModalOpen(false)}
                  className="px-4 py-2.5 border border-gray-200 rounded-xl text-gray-700 text-sm hover:bg-gray-50 font-semibold transition-all"
                >
                  Cancel
                </button>
                {!viewOnly && (
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex items-center gap-2 px-5 py-2.5 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-sm font-semibold transition-all shadow-lg shadow-gray-900/10"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="animate-spin" size={16} />
                        <span>Creating...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={16} />
                        <span>Convert to Service</span>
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

export default Offers;