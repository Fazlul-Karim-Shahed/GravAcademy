'use client';

import React, { useEffect, useState, useId } from 'react';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { api } from '@/lib/api';
import { FileUploadField } from '@/components/ui/FileUploadField';
import { formatBDDate } from '@/lib/dateUtils';
import { useAuth } from '@/context/AuthContext';
import {
  ArrowLeft,
  DollarSign,
  Search,
  PlusCircle,
  Printer,
  Calendar,
  CreditCard,
  Phone,
  RefreshCw,
  Wallet,
  TrendingUp,
  AlertCircle,
  FileText,
  User,
  CheckCircle2,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  Filter,
  Upload,
  RotateCcw,
  Eye,
  Info,
  Mail,
  GraduationCap,
  Building2,
  X,
  Trash2,
} from 'lucide-react';
import { UserAvatar } from '@/components/common/UserAvatar';
import { MoneyReceiptModal, PaymentReceiptData } from '@/components/finance/MoneyReceiptModal';
import { useSiteSettings } from '@/context/SiteSettingsContext';
import ComingSoonCard from '@/components/common/ComingSoonCard';

interface FinancialStats {
  totalRevenue: number;
  totalTransactions: number;
  totalDue: number;
  todayTotal: number;
  todayGross?: number;
  todayRefund?: number;
  todayCount: number;
  byMethod: {
    cash: number;
    bkash: number;
    nagad: number;
    bank: number;
  };
}

interface StudentOption {
  _id: string;
  name: string;
  gravId: string;
  phone?: string;
}

interface BatchOption {
  _id: string;
  name: string;
}

export interface GroupedStudentBatchPayment {
  key: string;
  gravId: PaymentReceiptData['gravId'];
  batchId?: PaymentReceiptData['batchId'];
  courseId?: PaymentReceiptData['courseId'];
  totalAmountPaid: number;
  totalDue: number;
  lastPaymentDate?: string;
  payments: PaymentReceiptData[];
  latestPayment: PaymentReceiptData;
}

export default function AdminFinancePage() {
  const { user } = useAuth();
  const { loading: loadingSettings, isFeatureEnabled } = useSiteSettings();
  const can = (permission: string) => user?.effectivePermissions?.includes(permission) ?? false;
  const canCollectPayment = can('finance.collect');
  const [payments, setPayments] = useState<PaymentReceiptData[]>([]);
  const [stats, setStats] = useState<FinancialStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedMethod, setSelectedMethod] = useState('all');
  const [confirmDialog, setConfirmDialog] = useState<{ message: string; onConfirm: () => void } | null>(null);
  const [actionNotice, setActionNotice] = useState('');
  const [actionErrorMsg, setActionErrorMsg] = useState('');
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);
  const [activeReceiptPayments, setActiveReceiptPayments] = useState<PaymentReceiptData[]>([]);
  const [activeDetailsGroup, setActiveDetailsGroup] = useState<GroupedStudentBatchPayment | null>(null);
  const [loadingHistoryKey, setLoadingHistoryKey] = useState<string | null>(null);

  const normalizePayment = (payment: any): PaymentReceiptData => ({
    ...payment,
    gravId: typeof payment.gravId === 'object' && payment.gravId
      ? payment.gravId
      : payment.student || { name: 'অজ্ঞাত শিক্ষার্থী', gravId: String(payment.gravId || '') },
  });

  // Helper to fetch complete payment history for a student and batch
  const handleOpenReceiptWithHistory = async (group: GroupedStudentBatchPayment) => {
    const gravId = group.gravId?._id || (group.gravId as any);
    const batchId = group.batchId?._id || (group.batchId as any);

    setActiveReceipt(group.latestPayment);
    setActiveReceiptPayments(group.payments);

    if (gravId && batchId && batchId !== 'no_batch') {
      try {
        const res = await api.get(`/finance/student-batch-payments?gravId=${gravId}&batchId=${batchId}`);
        if (res.data?.success && res.data.data?.length > 0) {
          setActiveReceiptPayments(res.data.data);
        }
      } catch (err) {
        console.error('Failed to fetch full receipt payments history:', err);
      }
    }
  };

  const handleOpenDetailsWithHistory = async (group: GroupedStudentBatchPayment) => {
    setActiveDetailsGroup(group);

    const gravId = group.gravId?._id || (group.gravId as any);
    const batchId = group.batchId?._id || (group.batchId as any);

    if (gravId && batchId && batchId !== 'no_batch') {
      setLoadingHistoryKey(group.key);
      try {
        const res = await api.get(`/finance/student-batch-payments?gravId=${gravId}&batchId=${batchId}`);
        if (res.data?.success && res.data.data?.length > 0) {
          const fullPayments: PaymentReceiptData[] = res.data.data;
          const totalPaid = fullPayments.reduce((sum, p) => sum + (p.amountPaid || 0), 0);
          const studentFee = group.latestPayment.totalFee || 0;
          const calculatedDue = studentFee > 0 ? studentFee - totalPaid : group.totalDue;

          setActiveDetailsGroup((prev) => {
            if (!prev || prev.key !== group.key) return prev;
            return {
              ...prev,
              payments: fullPayments,
              totalAmountPaid: totalPaid,
              totalDue: calculatedDue,
            };
          });
        }
      } catch (err) {
        console.error('Failed to fetch full details installment history:', err);
      } finally {
        setLoadingHistoryKey(null);
      }
    }
  };

  // Group payments so each student in a batch appears once in the list
  const groupedPayments: GroupedStudentBatchPayment[] = React.useMemo(() => {
    const map = new Map<string, GroupedStudentBatchPayment>();

    for (const p of payments) {
      const studentKey = p.gravId?._id || p.gravId?.gravId || (p.gravId as any) || 'unknown';
      const batchKey = p.batchId?._id || (p.batchId as any) || 'no_batch';
      const key = `${studentKey}_${batchKey}`;

      if (!map.has(key)) {
        map.set(key, {
          key,
          gravId: p.gravId,
          batchId: p.batchId,
          courseId: p.courseId,
          totalAmountPaid: p.amountPaid || 0,
          totalDue: p.dueAmount !== undefined ? p.dueAmount : 0,
          lastPaymentDate: p.paidAt || p.createdAt,
          payments: [p],
          latestPayment: p,
        });
      } else {
        const item = map.get(key)!;
        item.payments.push(p);
        item.totalAmountPaid += (p.amountPaid || 0);

        // Keep the latest payment as primary reference
        const curTime = new Date(item.latestPayment.paidAt || item.latestPayment.createdAt || 0).getTime();
        const thisTime = new Date(p.paidAt || p.createdAt || 0).getTime();
        if (thisTime >= curTime) {
          item.latestPayment = p;
          item.lastPaymentDate = p.paidAt || p.createdAt;
          if (p.courseId) item.courseId = p.courseId;
        }
      }
    }

    // Final pass: Compute student's locked batchFee snapshot and due = max(0, studentBatchFee - totalAmountPaid)
    map.forEach((item) => {
      // If server pre-calculated lifetime totalPaid for this student & batch, prioritize it over date-filtered slice
      if (item.latestPayment.totalPaid !== undefined) {
        item.totalAmountPaid = item.latestPayment.totalPaid;
      }

      // If server pre-calculated lifetime dueAmount, prioritize it directly to avoid date-filtered slice distortion
      if (item.latestPayment.dueAmount !== undefined) {
        item.totalDue = item.latestPayment.dueAmount;
      } else {
        const courseDoc = item.courseId || item.latestPayment.courseId;
        const studentBatchFee =
          (item.latestPayment.totalFee !== undefined && item.latestPayment.totalFee > 0)
            ? item.latestPayment.totalFee
            : courseDoc?.discountPrice ??
              courseDoc?.courseFee ??
              courseDoc?.regularPrice ??
              0;

        if (studentBatchFee > 0) {
          item.totalDue = studentBatchFee - item.totalAmountPaid;
          item.latestPayment.totalFee = studentBatchFee;
          item.latestPayment.dueAmount = Math.max(0, item.totalDue);
        }
      }
    });

    return Array.from(map.values());
  }, [payments]);

  // New Filters: Card click filter & Date Range Filter & Pagination
  const [cardFilterType, setCardFilterType] = useState<'none' | 'total' | 'today' | 'due'>('none');
  const [dateRangePreset, setDateRangePreset] = useState<'all' | 'today' | 'last_month' | 'custom'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Collect Payment Modal State
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentOption | null>(null);
  const [collectBatchId, setCollectBatchId] = useState('');
  const [collectAmount, setCollectAmount] = useState<number | string>('');
  const [collectMethod, setCollectMethod] = useState<'cash' | 'bkash' | 'nagad' | 'rocket' | 'bank_transfer' | 'other'>('cash');
  const [collectTrxId, setCollectTrxId] = useState('');
  const [collectSender, setCollectSender] = useState('');
  const [collectDocUrl, setCollectDocUrl] = useState('');
  const [selectedCollectDoc, setSelectedCollectDoc] = useState<File | null>(null);
  const [uploadingCollectDoc, setUploadingCollectDoc] = useState(false);
  const [collectDocSuccess, setCollectDocSuccess] = useState('');
  const [collectNotes, setCollectNotes] = useState('');
  const [collectSubmitting, setCollectSubmitting] = useState(false);
  const [collectError, setCollectError] = useState('');

  // Refund / Adjustment Modal State
  const [refundTargetGroup, setRefundTargetGroup] = useState<GroupedStudentBatchPayment | null>(null);
  const [refundAmount, setRefundAmount] = useState<number | string>('');
  const [refundMethod, setRefundMethod] = useState<'cash' | 'bkash' | 'nagad' | 'rocket' | 'bank_transfer' | 'other'>('cash');
  const [refundTrxId, setRefundTrxId] = useState('');
  const [refundSender, setRefundSender] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [refundError, setRefundError] = useState('');

  const handleCollectFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 20 * 1024 * 1024) {
      setCollectError('ফাইলের সাইজ সর্বোচ্চ ২০ মেগাবাইট হতে পারবে।');
      return;
    }

    setCollectDocSuccess('');
    setCollectError('');
    setSelectedCollectDoc(file);
    setCollectDocUrl('');
    setCollectDocSuccess(`"${file.name}" নির্বাচিত হয়েছে। পেমেন্ট সেভ করলে আপলোড হবে।`);
  };

  const uploadSelectedCollectDoc = async () => {
    if (!selectedCollectDoc) return '';
    setUploadingCollectDoc(true);

    try {
      const formData = new FormData();
      formData.append('document', selectedCollectDoc);

      const res = await api.post('/finance/upload-document', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (res.data?.success && res.data.data?.fileUrl) {
        return res.data.data.fileUrl as string;
      } else {
        throw new Error(res.data?.message || 'ডকুমেন্ট আপলোড করা যায়নি।');
      }
    } catch (err: any) {
      console.error('Document upload error:', err);
      throw new Error(err.response?.data?.message || 'ফাইল আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      setUploadingCollectDoc(false);
    }
  };

  const [togglingPaidKey, setTogglingPaidKey] = useState<string | null>(null);

  const handleToggleManualPaid = async (group: GroupedStudentBatchPayment) => {
    const gravId = group.gravId?._id || (group.gravId as any);
    const batchId = group.batchId?._id || (group.batchId as any);
    const currentlyManualPaid = Boolean(group.latestPayment.isManualPaid);
    const willBePaid = !currentlyManualPaid;

    const confirmMsg = willBePaid
      ? `আপনি কি "${group.gravId?.name}" এর এই কোর্সের ফি ম্যানুয়ালি "পরিশোধিত" (Paid) করতে চান?\n\n• পরিশোধিত করলে মোট বকেয়ার (Due) হিসেব থেকে এই বকেয়াটি বাদ হয়ে যাবে।\n• তবে শিক্ষার্থীর রো-তে পরিশোধিত ও বকেয়ার অংক যথারীতি প্রদর্শিত থাকবে।`
      : `আপনি কি "${group.gravId?.name}" এর ম্যানুয়াল পেইড স্ট্যাটাস প্রত্যাহার করতে চান?\n\n• এর ফলে বকেয়া থাকলে তা পুনরায় সিস্টেমের মোট বকেয়াতে যোগ হবে।`;

    setConfirmDialog({
      message: confirmMsg,
      onConfirm: () => executeToggleManualPaid(group, gravId, batchId, willBePaid),
    });
  };

  const executeToggleManualPaid = async (
    group: GroupedStudentBatchPayment,
    gravId: string,
    batchId: string,
    willBePaid: boolean
  ) => {

    setTogglingPaidKey(group.key);
    try {
      const res = await api.post('/finance/toggle-paid', {
        gravId,
        batchId,
        isManualPaid: willBePaid,
      });

      if (res.data?.success) {
        // Refetch main list and summary stats
        await fetchPayments();
        if (activeDetailsGroup && activeDetailsGroup.key === group.key) {
          // Re-pull the fresh installment history/totals instead of patching
          // just the isManualPaid flag, so the drawer never shows stale totals.
          await handleOpenDetailsWithHistory({
            ...activeDetailsGroup,
            latestPayment: {
              ...activeDetailsGroup.latestPayment,
              isManualPaid: willBePaid,
            },
          });
        }
      } else {
        setActionErrorMsg(res.data?.message || 'স্ট্যাটাস আপডেট করা সম্ভব হয়নি');
      }
    } catch (err: any) {
      console.error('Toggle manual paid error:', err);
      setActionErrorMsg(err.response?.data?.message || 'স্ট্যাটাস আপডেট করতে ত্রুটি ঘটেছে');
    } finally {
      setTogglingPaidKey(null);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRefundError('');

    if (!refundTargetGroup) return;

    const numRefund = Number(refundAmount);
    if (isNaN(numRefund) || numRefund <= 0) {
      setRefundError('ফেরতের টাকার পরিমাণ সঠিক নয়');
      return;
    }

    setRefundSubmitting(true);
    try {
      const gravId = refundTargetGroup.gravId?._id || (refundTargetGroup.gravId as any);
      const batchId = refundTargetGroup.batchId?._id || (refundTargetGroup.batchId as any);

      const res = await api.post('/finance/refund-payment', {
        gravId,
        batchId,
        refundAmount: numRefund,
        paymentMethod: refundMethod,
        transactionId: refundTrxId.trim() || undefined,
        senderNumber: refundSender.trim() || undefined,
        notes: refundNotes.trim() || 'অতিরিক্ত টাকা রিফান্ড / ফেরত প্রদান',
      });

      if (res.data?.success) {
        setActionNotice(res.data?.message || 'টাকা সফলভাবে রিফান্ড করা হয়েছে!');
        setRefundTargetGroup(null);
        setRefundAmount('');
        setRefundTrxId('');
        setRefundSender('');
        setRefundNotes('');
        setActiveDetailsGroup(null);

        // Refetch main list and show refund receipt
        await fetchPayments();
        if (res.data.data) {
          setActiveReceipt(res.data.data);
        }
      } else {
        setRefundError(res.data?.message || 'রিফান্ড প্রক্রিয়াকরণ করা যায়নি');
      }
    } catch (err: any) {
      console.error('Refund submit error:', err);
      setRefundError(err.response?.data?.message || err.message || 'রিফান্ড প্রক্রিয়াকরণে সমস্যা হয়েছে');
    } finally {
      setRefundSubmitting(false);
    }
  };

  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);

  const handleDeletePayment = async (paymentId: string, receiptNo: string, amount: number) => {
    if (!paymentId || paymentId.startsWith('due_')) {
      setActionErrorMsg('এটি একটি বকেয়া নোটিশ, কোনো রেকর্ডকৃত লেনদেন নয়।');
      return;
    }

    const confirmMsg = `আপনি কি নিশ্চিত যে রিসিট "${receiptNo}" (৳${amount.toLocaleString('bn-BD')}) ডিলিট করতে চান?\n\nএটি ডিলিট করলে শিক্ষার্থীর পরিশোধিত টাকার পরিমাণ হ্রাস পাবে এবং বকেয়া পুনরায় হিসাব হবে।`;
    setConfirmDialog({ message: confirmMsg, onConfirm: () => executeDeletePayment(paymentId) });
  };

  const executeDeletePayment = async (paymentId: string) => {

    setDeletingPaymentId(paymentId);
    try {
      const res = await api.delete(`/finance/payments/${paymentId}`);
      if (res.data?.success) {
        setActionNotice('পেমেন্ট ট্রানজ্যাকশনটি সফলভাবে মুছে ফেলা হয়েছে!');
        
        // Update activeDetailsGroup if currently open
        if (activeDetailsGroup) {
          const remainingInGroup = activeDetailsGroup.payments.filter((p) => p._id !== paymentId);
          if (remainingInGroup.length === 0) {
            setActiveDetailsGroup(null);
          } else {
            const newTotalPaid = remainingInGroup.reduce((s, p) => s + (p.amountPaid || 0), 0);
            const studentFee = activeDetailsGroup.latestPayment.totalFee || 0;
            const newDue = Math.max(0, studentFee - newTotalPaid);
            setActiveDetailsGroup({
              ...activeDetailsGroup,
              payments: remainingInGroup,
              totalAmountPaid: newTotalPaid,
              totalDue: newDue,
            });
          }
        }

        // Refetch main list and summary stats
        fetchPayments();
      } else {
        setActionErrorMsg(res.data?.message || 'পেমেন্ট মুছে ফেলা সম্ভব হয়নি');
      }
    } catch (err: any) {
      console.error('Delete payment error:', err);
      setActionErrorMsg(err.response?.data?.message || 'পেমেন্ট ডিলিট করতে ত্রুটি ঘটেছে');
    } finally {
      setDeletingPaymentId(null);
    }
  };


  useEffect(() => {
    fetchPayments();
    if (canCollectPayment) fetchStudentsAndBatches();
  }, [selectedMethod, cardFilterType, dateRangePreset, startDate, endDate, currentPage, canCollectPayment]);

  const fetchPayments = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.append('search', search.trim());
      if (selectedMethod !== 'all') params.append('paymentMethod', selectedMethod);
      if (cardFilterType !== 'none') params.append('filterType', cardFilterType);

      // Handle Date Presets or Custom Dates
      if (dateRangePreset === 'today') {
        const todayStr = new Date().toISOString().split('T')[0];
        params.append('startDate', todayStr);
        params.append('endDate', todayStr);
      } else if (dateRangePreset === 'last_month') {
        const now = new Date();
        const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
        params.append('startDate', lastMonth.toISOString().split('T')[0]);
        params.append('endDate', now.toISOString().split('T')[0]);
      } else if (dateRangePreset === 'custom') {
        if (startDate) params.append('startDate', startDate);
        if (endDate) params.append('endDate', endDate);
      }

      params.append('page', currentPage.toString());
      params.append('limit', '20');

      const res = await api.get(`/finance/admin-payments?${params.toString()}`);
      if (res.data?.success) {
        setPayments((res.data.data || []).map(normalizePayment));
        setStats(res.data.summary || null);
        if (res.data.meta) {
          setTotalPages(res.data.meta.totalPages || 1);
          setTotalCount(res.data.meta.totalCount || 0);
        }
      }
    } catch (err) {
      console.error('Failed to fetch payments:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResetFilters = () => {
    setCardFilterType('none');
    setSelectedMethod('all');
    setDateRangePreset('all');
    setStartDate('');
    setEndDate('');
    setSearch('');
    setCurrentPage(1);
  };

  const handleCardClick = (type: 'total' | 'today' | 'due') => {
    if (cardFilterType === type) {
      setCardFilterType('none'); // Toggle off if clicked again -> returns to all/reset view
      if (dateRangePreset === 'today') {
        setDateRangePreset('all');
        setStartDate('');
        setEndDate('');
      }
    } else {
      setCardFilterType(type);
      if (type === 'today') {
        setDateRangePreset('today');
      }
    }
    setCurrentPage(1);
  };

  const fetchStudentsAndBatches = async () => {
    try {
      const [userRes, batchRes] = await Promise.all([
        api.get('/operational-students'),
        api.get('/batches'),
      ]);
      if (userRes.data?.success) setStudents(userRes.data.data || []);
      if (batchRes.data?.success) setBatches(batchRes.data.data || []);
    } catch (err) {
      console.error('Failed to fetch helper lists:', err);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchPayments();
  };

  const handleCollectPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCollectError('');

    if (!selectedStudent) {
      setCollectError('অনুগ্রহ করে একজন শিক্ষার্থী নির্বাচন করুন');
      return;
    }

    const numAmount = Number(collectAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setCollectError('পরিশোধিত টাকার পরিমাণ সঠিক নয়');
      return;
    }

    setCollectSubmitting(true);
    try {
      const submittedCollectDocUrl = selectedCollectDoc
        ? await uploadSelectedCollectDoc()
        : collectDocUrl.trim();
      const payload = {
        gravId: selectedStudent.gravId,
        batchId: collectBatchId || undefined,
        amountPaid: numAmount,
        paymentMethod: collectMethod,
        paymentType: 'due_payment',
        transactionId: collectTrxId.trim() || undefined,
        senderNumber: collectSender.trim() || undefined,
        documentUrl: submittedCollectDocUrl || undefined,
        notes: collectNotes.trim() || undefined,
      };

      const res = await api.post('/finance/collect-payment', payload);
      if (res.data?.success) {
        setIsCollectModalOpen(false);
        // Reset form
        setSelectedStudent(null);
        setCollectBatchId('');
        setCollectAmount('');
        setCollectTrxId('');
        setCollectSender('');
        setCollectDocUrl('');
        setSelectedCollectDoc(null);
        setCollectNotes('');

        // Reload payments and open receipt
        fetchPayments();
        if (res.data.data) {
          setActiveReceipt(res.data.data);
        }
      } else {
        setCollectError(res.data?.message || 'পেমেন্ট গ্রহণ সম্পন্ন হয়নি');
      }
    } catch (err: any) {
      setCollectError(err.response?.data?.message || err.message || 'পেমেন্ট জমা করতে ত্রুটি ঘটেছে');
    } finally {
      setCollectSubmitting(false);
    }
  };

  const filteredStudentsForSelect = studentSearch.trim()
    ? students.filter(
        (s) =>
          s.name?.toLowerCase().includes(studentSearch.toLowerCase()) ||
          s.gravId?.toLowerCase().includes(studentSearch.toLowerCase()) ||
          (s.phone && s.phone.includes(studentSearch))
      )
    : students.slice(0, 8);

  if (loadingSettings) return <div className="min-h-screen flex items-center justify-center">লোড হচ্ছে...</div>;
  if (!isFeatureEnabled('finance', user?.role === 'superadmin')) return <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-slate-50 dark:bg-[#0b0d12]"><ComingSoonCard feature="Finance Management" /></div>;
  return (
    <div className="ga-page ga-admin-page py-10 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Non-blocking action notice/error banners (replace blocking alert()) */}
        {actionNotice && (
          <div className="mb-4 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span className="font-bold">{actionNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice('')}
              className="text-emerald-600 hover:text-emerald-800 font-black px-2"
            >
              ✕
            </button>
          </div>
        )}
        {actionErrorMsg && (
          <div className="mb-4 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span className="font-bold">{actionErrorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionErrorMsg('')}
              className="text-rose-600 hover:text-rose-800 font-black px-2"
            >
              ✕
            </button>
          </div>
        )}

        <AdminPageHeader title="ফাইন্যান্স ম্যানেজমেন্ট" description="Payment, income, expense এবং financial report পরিচালনা করুন।" actions={<>
            {can('finance.expense_manage') && (
              <Link
                href={user?.role === 'employee' ? '/employee/finance/company-expenses' : '/admin/finance/company-expenses'}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white dark:bg-[#111318] border border-slate-200 dark:border-[#262b34] hover:border-orange-300 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
              >
                <Building2 className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                Company Expense
              </Link>
            )}
            {(canCollectPayment || can('finance.manual_paid')) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedStudent(null);
                  setCollectBatchId('');
                  setCollectAmount('');
                  setCollectError('');
                  setStudentSearch('');
                  setIsCollectModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 active:scale-[0.98] text-white text-xs font-bold shadow-md shadow-orange-950/25 transition-all cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                নতুন পেমেন্ট / বকেয়া গ্রহণ
              </button>
            )}
          </>} />

        {/* 4 Financial Stat Cards (Clickable Filters) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {/* Card 1: Total Revenue (Total Filter) */}
          <div
            onClick={() => handleCardClick('total')}
            className={`flex cursor-pointer items-center justify-between rounded-xl border p-5 transition-colors ${
              cardFilterType === 'total'
                ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/20'
                : 'bg-white dark:bg-[#111318] border-slate-200/80 dark:border-[#262b34] hover:border-emerald-200 dark:hover:border-emerald-800/60'
            }`}
          >
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  সর্বমোট কালেকশন
                </span>
                {cardFilterType === 'total' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                )}
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                ৳{stats?.totalRevenue?.toLocaleString('bn-BD') || 0}
              </div>
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1 inline-block">
                {stats?.totalTransactions || 0} টি সম্পন্ন লেনদেন {cardFilterType === 'total' ? '• ফিল্টার সক্রিয়' : '• ক্লিক করুন'}
              </span>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-lg border border-emerald-100 dark:border-emerald-800/60 shrink-0">
              ৳
            </div>
          </div>

          {/* Card 2: Today's Collection (Clickable Filter) */}
          <div
            onClick={() => handleCardClick('today')}
            className={`flex cursor-pointer items-center justify-between rounded-xl border p-5 transition-colors ${
              cardFilterType === 'today'
                ? 'bg-blue-50/80 dark:bg-blue-950/50 border-blue-400 dark:border-blue-600 ring-2 ring-blue-500/20'
                : 'bg-white dark:bg-[#111318] border-slate-200/80 dark:border-[#262b34] hover:border-blue-200 dark:hover:border-blue-800/60'
            }`}
          >
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  আজকের আদায়
                </span>
                {cardFilterType === 'today' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                )}
              </div>
              <div className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1">
                {stats?.todayTotal !== undefined && stats.todayTotal < 0
                  ? `-৳${Math.abs(stats.todayTotal).toLocaleString('bn-BD')}`
                  : `৳${stats?.todayTotal?.toLocaleString('bn-BD') || 0}`}
              </div>
              <span className="text-[11px] text-blue-600/80 dark:text-blue-400 font-semibold mt-1 inline-block">
                {stats?.todayRefund && stats.todayRefund > 0 ? (
                  <>
                    আদায়: ৳{(stats.todayGross || 0).toLocaleString('bn-BD')} • ফেরত: ৳{stats.todayRefund.toLocaleString('bn-BD')}
                  </>
                ) : (
                  <>আজ {stats?.todayCount || 0} টি রিসিট {cardFilterType === 'today' ? '• ফিল্টার সক্রিয়' : '• ক্লিক করুন'}</>
                )}
              </span>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center border border-blue-100 dark:border-blue-800/60 shrink-0">
              <TrendingUp className="w-6 h-6" />
            </div>
          </div>

          {/* Card 3: Total Due (Clickable Filter) */}
          <div
            onClick={() => handleCardClick('due')}
            className={`flex cursor-pointer items-center justify-between rounded-xl border p-5 transition-colors ${
              cardFilterType === 'due'
                ? 'bg-rose-50/80 dark:bg-rose-950/50 border-rose-400 dark:border-rose-600 ring-2 ring-rose-500/20'
                : 'bg-white dark:bg-[#111318] border-slate-200/80 dark:border-[#262b34] hover:border-rose-200 dark:hover:border-rose-800/60'
            }`}
          >
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  মোট বকেয়া (Due)
                </span>
                {cardFilterType === 'due' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                )}
              </div>
              <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">
                ৳{stats?.totalDue?.toLocaleString('bn-BD') || 0}
              </div>
              <span className="text-[11px] text-rose-500 font-semibold mt-1 inline-block">
                {cardFilterType === 'due' ? 'বকেয়া থাকা পেমেন্ট ফিল্টার সক্রিয়' : 'বকেয়া তালিকা দেখতে ক্লিক করুন'}
              </span>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-100 dark:border-rose-800/60 shrink-0">
              <AlertCircle className="w-6 h-6" />
            </div>
          </div>

          {/* Card 4: Method Breakdown */}
          <div className="ga-card p-5 flex flex-col justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              মাধ্যমভিত্তিক আদায়
            </span>
            <div className="grid grid-cols-4 gap-1.5 mt-2 text-center text-xs">
              <div
                onClick={() => {
                  setSelectedMethod(selectedMethod === 'cash' ? 'all' : 'cash');
                  setCurrentPage(1);
                }}
                className={`p-1.5 rounded-xl cursor-pointer transition-all border ${
                  selectedMethod === 'cash'
                    ? 'bg-gradient-to-r from-orange-600 to-orange-700 text-white border-orange-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-[#151921] border-slate-200/60 dark:border-[#262b34] hover:bg-slate-100 dark:hover:bg-[#1c222d]'
                }`}
                title="ক্যাশ লেনদেন ফিল্টার করতে ক্লিক করুন"
              >
                <span className={`text-[10px] block font-bold ${selectedMethod === 'cash' ? 'opacity-90 text-white' : 'text-slate-400'}`}>
                  ক্যাশ
                </span>
                <span className="font-extrabold text-[11px] block mt-0.5 truncate">
                  ৳{stats?.byMethod?.cash ? stats.byMethod.cash.toLocaleString('bn-BD') : 0}
                </span>
              </div>

              <div
                onClick={() => {
                  setSelectedMethod(selectedMethod === 'bkash' ? 'all' : 'bkash');
                  setCurrentPage(1);
                }}
                className={`p-1.5 rounded-xl cursor-pointer transition-all border ${
                  selectedMethod === 'bkash'
                    ? 'bg-pink-600 text-white border-pink-600 shadow-xs ring-2 ring-pink-500/20'
                    : 'bg-pink-50/70 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 border-pink-200/60 dark:border-pink-800/50 hover:bg-pink-100'
                }`}
                title="বিকাশ লেনদেন ফিল্টার করতে ক্লিক করুন"
              >
                <span className={`text-[10px] block font-bold ${selectedMethod === 'bkash' ? 'text-white' : 'text-pink-500'}`}>
                  বিকাশ
                </span>
                <span className="font-extrabold text-[11px] block mt-0.5 truncate">
                  ৳{stats?.byMethod?.bkash ? stats.byMethod.bkash.toLocaleString('bn-BD') : 0}
                </span>
              </div>

              <div
                onClick={() => {
                  setSelectedMethod(selectedMethod === 'nagad' ? 'all' : 'nagad');
                  setCurrentPage(1);
                }}
                className={`p-1.5 rounded-xl cursor-pointer transition-all border ${
                  selectedMethod === 'nagad'
                    ? 'bg-gradient-to-r from-orange-600 to-orange-700 text-white border-orange-600 shadow-xs ring-2 ring-orange-500/20'
                    : 'bg-orange-50/70 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border-orange-200/60 dark:border-orange-800/50 hover:bg-orange-100'
                }`}
                title="নগদ লেনদেন ফিল্টার করতে ক্লিক করুন"
              >
                <span className={`text-[10px] block font-bold ${selectedMethod === 'nagad' ? 'text-white' : 'text-orange-500'}`}>
                  নগদ
                </span>
                <span className="font-extrabold text-[11px] block mt-0.5 truncate">
                  ৳{stats?.byMethod?.nagad ? stats.byMethod.nagad.toLocaleString('bn-BD') : 0}
                </span>
              </div>

              <div
                onClick={() => {
                  setSelectedMethod(selectedMethod === 'bank_transfer' ? 'all' : 'bank_transfer');
                  setCurrentPage(1);
                }}
                className={`p-1.5 rounded-xl cursor-pointer transition-all border ${
                  selectedMethod === 'bank_transfer'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs ring-2 ring-indigo-500/20'
                    : 'bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200/60 dark:border-indigo-800/50 hover:bg-indigo-100'
                }`}
                title="ব্যাংক লেনদেন ফিল্টার করতে ক্লিক করুন"
              >
                <span className={`text-[10px] block font-bold ${selectedMethod === 'bank_transfer' ? 'text-white' : 'text-indigo-500'}`}>
                  ব্যাংক
                </span>
                <span className="font-extrabold text-[11px] block mt-0.5 truncate">
                  ৳{stats?.byMethod?.bank ? stats.byMethod.bank.toLocaleString('bn-BD') : 0}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Date Filter & Control Bar */}
        <div className="ga-operation-toolbar mb-6 block p-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Search input */}
            <form onSubmit={handleSearchSubmit} className="relative w-full lg:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="রিসিট নং, শিক্ষার্থী, আইডি বা TrxID..."
                className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </form>

            {/* Date Presets (All / Today / Last Month / Custom Date) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-400 mr-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> সময়কাল:
              </span>
              {[
                { id: 'all', label: 'সব সময়' },
                { id: 'today', label: 'আজকের' },
                { id: 'last_month', label: 'গত ১ মাস' },
                { id: 'custom', label: 'নির্দিষ্ট তারিখ' },
              ].map((d) => (
                <button
                  key={d.id}
                  onClick={() => {
                    setDateRangePreset(d.id as any);
                    if (d.id === 'all') {
                      setStartDate('');
                      setEndDate('');
                    }
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    dateRangePreset === d.id
                      ? 'bg-gradient-to-r from-orange-600 to-orange-700 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-[#151921] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#1c222d]'
                  }`}
                >
                  {d.label}
                </button>
              ))}

              {(cardFilterType !== 'none' || dateRangePreset !== 'all' || selectedMethod !== 'all' || search) && (
                <button
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 hover:bg-rose-100 transition-colors ml-1 cursor-pointer"
                  title="ফিল্টার রিসেট করুন"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> ফিল্টার রিসেট
                </button>
              )}
            </div>
          </div>

          {/* Custom Date Pickers (Shown when 'custom' is selected) */}
          {dateRangePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100 dark:border-[#262b34] text-xs">
              <span className="font-bold text-slate-500">তারিখ নির্বাচন:</span>
              <div className="flex items-center gap-2">
                <span className="text-slate-400">হতে</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-400">পর্যন্ত</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {/* Payment Method Pills */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-[#262b34] overflow-x-auto">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-400 mr-1 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5" /> মাধ্যম:
              </span>
              {[
                { id: 'all', label: 'সকল' },
                { id: 'cash', label: '💵 ক্যাশ' },
                { id: 'bkash', label: '📱 বিকাশ' },
                { id: 'nagad', label: '📱 নগদ' },
                { id: 'bank_transfer', label: '🏦 ব্যাংক' },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setSelectedMethod(m.id);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    selectedMethod === m.id
                      ? 'bg-gradient-to-r from-orange-600 to-orange-700 text-white shadow-2xs'
                      : 'bg-slate-100 dark:bg-[#151921] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#1c222d]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              onClick={fetchPayments}
              className="p-1.5 rounded-xl text-slate-400 hover:text-orange-600 hover:bg-slate-100 dark:hover:bg-[#151921] transition-colors"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-orange-500' : ''}`} />
            </button>
          </div>
        </div>

        {/* Transactions & Receipts Table */}
        <div className="ga-data-panel">
          {/* Mobile Card View (< md) */}
          <div className="block md:hidden divide-y divide-slate-100 dark:divide-[#262b34]">
            {loading ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-orange-500" />
                পেমেন্ট ডাটা লোড হচ্ছে...
              </div>
            ) : groupedPayments.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                কোনো লেনদেনের তথ্য পাওয়া যায়নি।
              </div>
            ) : (
              groupedPayments.map((group) => {
                const latestP = group.latestPayment;
                const payDate = group.lastPaymentDate
                  ? formatBDDate(group.lastPaymentDate, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                  : '—';

                return (
                  <div key={group.key} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-xs text-orange-600 dark:text-orange-400 select-all block">
                          {latestP.receiptNo}
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] text-slate-400">{payDate}</span>
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-100 dark:bg-[#151921] text-slate-600 dark:text-slate-300">
                            {latestP.paymentMethod === 'bkash'
                              ? '📱 বিকাশ'
                              : latestP.paymentMethod === 'nagad'
                              ? '📱 নগদ'
                              : latestP.paymentMethod === 'bank_transfer'
                              ? '🏦 ব্যাংক'
                              : latestP.paymentMethod === 'rocket'
                              ? '📱 রকেট'
                              : '💵 ক্যাশ'}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          ৳{group.totalAmountPaid.toLocaleString('bn-BD')}
                        </div>
                        {group.latestPayment.isManualPaid ? (
                          <div>
                            {group.totalDue > 0 ? (
                              <>
                                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                  ৳{group.totalDue.toLocaleString('bn-BD')}
                                </div>
                                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block -mt-0.5">
                                  (পরিশোধিত)
                                </span>
                              </>
                            ) : group.totalDue < 0 ? (
                              <>
                                <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                  +৳{Math.abs(group.totalDue).toLocaleString('bn-BD')}
                                </div>
                                <span className="text-[10px] font-bold text-emerald-600/80 dark:text-emerald-400/80 block -mt-0.5">
                                  (অতিরিক্ত • পরিশোধিত)
                                </span>
                              </>
                            ) : (
                              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                (পরিশোধিত)
                              </span>
                            )}
                          </div>
                        ) : group.totalDue > 0 ? (
                          <div className="text-xs font-bold text-rose-500">
                            বকেয়া: ৳{group.totalDue.toLocaleString('bn-BD')}
                          </div>
                        ) : group.totalDue < 0 ? (
                          <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            অতিরিক্ত: +৳{Math.abs(group.totalDue).toLocaleString('bn-BD')}
                          </div>
                        ) : (
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">পরিশোধিত</span>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-[#151921] p-2.5 rounded-xl text-xs space-y-1 border border-slate-100 dark:border-[#262b34]">
                      <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center justify-between">
                        <span>{group.gravId?.name || 'অজ্ঞাত'}</span>
                        <span className="font-mono text-[10px] text-slate-400">Grav ID: #{group.gravId?.gravId || '—'}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                        <span>{group.batchId?.name || '—'}</span>
                        <span className="text-slate-400 truncate max-w-[150px]">{group.courseId?.title || ''}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      {group.totalDue > 0 && (can('finance.collect') || can('finance.manual_paid')) && (
                        <button
                          onClick={() => {
                            if (group.gravId) {
                              setSelectedStudent({
                                _id: group.gravId._id || (group.gravId as any),
                                name: group.gravId.name,
                                gravId: group.gravId.gravId,
                                phone: group.gravId.phone,
                              });
                            }
                            if (group.batchId) {
                              setCollectBatchId(group.batchId._id || (group.batchId as any));
                            }
                            setCollectAmount(group.totalDue || 0);
                            setIsCollectModalOpen(true);
                          }}
                          className="flex-1 py-2 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 text-white text-xs font-bold flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                        >
                          <PlusCircle className="w-3.5 h-3.5" /> {can('finance.collect') ? 'বকেয়া জমা' : 'বকেয়া পরিচালনা'}
                        </button>
                      )}
                      {group.totalDue < 0 && can('finance.refund') && (
                        <button
                          onClick={() => {
                            setRefundTargetGroup(group);
                            setRefundAmount(Math.abs(group.totalDue));
                            setRefundError('');
                          }}
                          className="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> ফেরত দিন
                        </button>
                      )}
                      {group.totalAmountPaid > 0 && (
                        <button
                          onClick={() => handleOpenReceiptWithHistory(group)}
                          className="flex-1 py-2 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 text-xs font-bold flex items-center justify-center gap-1 border border-orange-200/60 dark:border-orange-800/60 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> রিসিট
                        </button>
                      )}
                      <button
                        onClick={() => handleOpenDetailsWithHistory(group)}
                        className="py-2 px-3 rounded-xl bg-slate-100 dark:bg-[#151921] hover:bg-slate-200 dark:hover:bg-[#1c222d] text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1 border border-slate-200 dark:border-[#262b34] cursor-pointer"
                      >
                        {loadingHistoryKey === group.key ? (
                          <RefreshCw className="w-3.5 h-3.5 text-orange-500 animate-spin" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-orange-500" />
                        )} Details
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table View (hidden on mobile, visible on md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80 dark:bg-[#151921]/60 text-slate-500 dark:text-slate-400 text-xs font-bold uppercase tracking-wider border-b border-slate-200/80 dark:border-[#262b34]">
                <tr>
                  <th className="py-4 px-6">রিসিট নং ও তারিখ</th>
                  <th className="py-4 px-6">শিক্ষার্থী</th>
                  <th className="py-4 px-6">ব্যাচ ও কোর্স</th>
                  <th className="py-4 px-6 text-right">মোট পরিশোধ</th>
                  <th className="py-4 px-6 text-right">বকেয়া</th>
                  <th className="py-4 px-6 text-center">অ্যাকশন / জমা</th>
                  <th className="py-4 px-6 text-center">রিসিট</th>
                  <th className="py-4 px-6 text-center">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#262b34]">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-slate-400 text-xs">
                      <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-orange-500" />
                      পেমেন্ট ডাটা লোড হচ্ছে...
                    </td>
                  </tr>
                ) : groupedPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-slate-400 text-xs">
                      কোনো লেনদেনের তথ্য পাওয়া যায়নি।
                    </td>
                  </tr>
                ) : (
                  groupedPayments.map((group) => {
                    const latestP = group.latestPayment;
                    const payDate = group.lastPaymentDate
                      ? new Date(group.lastPaymentDate).toLocaleDateString('bn-BD', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : '—';

                    return (
                      <tr
                        key={group.key}
                        className="hover:bg-slate-50/80 dark:hover:bg-[#151921]/40 transition-colors"
                      >
                        {/* Receipt No & Date */}
                        <td className="py-4 px-6">
                          <span className="font-mono font-bold text-xs text-orange-600 dark:text-orange-400 select-all block">
                            {latestP.receiptNo}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5 block">
                            {payDate}
                          </span>
                          <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-[#151921] text-slate-600 dark:text-slate-300">
                            {latestP.paymentMethod === 'bkash'
                              ? '📱 বিকাশ'
                              : latestP.paymentMethod === 'nagad'
                              ? '📱 নগদ'
                              : latestP.paymentMethod === 'bank_transfer'
                              ? '🏦 ব্যাংক'
                              : latestP.paymentMethod === 'rocket'
                              ? '📱 রকেট'
                              : '💵 ক্যাশ'}
                          </span>
                        </td>

                        {/* Student (Name and ID only) */}
                        <td className="py-4 px-6">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {group.gravId?.name || 'অজ্ঞাত'}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-400">
                            <span className="font-mono text-slate-500 dark:text-slate-300">
                              #{group.gravId?.gravId || 'N/A'}
                            </span>
                          </div>
                        </td>

                        {/* Batch & Course */}
                        <td className="py-4 px-6">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {group.batchId?.name || '—'}
                          </div>
                          {group.courseId?.title && (
                            <span className="text-xs text-slate-400 truncate block max-w-xs">
                              {group.courseId.title}
                            </span>
                          )}
                        </td>

                        {/* Total Paid Amount */}
                        <td className="py-4 px-6 text-right">
                          <div className="text-base font-black text-emerald-600 dark:text-emerald-400">
                            ৳{group.totalAmountPaid.toLocaleString('bn-BD')}
                          </div>
                        </td>

                        {/* Due Amount (Separate column) */}
                        <td className="py-4 px-6 text-right">
                          {group.latestPayment.isManualPaid ? (
                            <div className="text-right">
                              {group.totalDue > 0 ? (
                                <>
                                  <div className="text-sm font-black text-slate-700 dark:text-slate-300">
                                    ৳{group.totalDue.toLocaleString('bn-BD')}
                                  </div>
                                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block -mt-0.5">
                                    (পরিশোধিত)
                                  </span>
                                </>
                              ) : group.totalDue < 0 ? (
                                <>
                                  <div className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                                    +৳{Math.abs(group.totalDue).toLocaleString('bn-BD')}
                                  </div>
                                  <span className="text-[10px] font-bold text-emerald-600/80 dark:text-emerald-400/80 block -mt-0.5">
                                    (অতিরিক্ত • পরিশোধিত)
                                  </span>
                                </>
                              ) : (
                                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                  (পরিশোধিত)
                                </span>
                              )}
                            </div>
                          ) : group.totalDue > 0 ? (
                            // বকেয়া বাকি থাকলে লাল কালার
                            <div className="text-sm font-black text-rose-500">
                              ৳{group.totalDue.toLocaleString('bn-BD')}
                            </div>
                          ) : group.totalDue < 0 ? (
                            // বেশি দিলে সবুজ কালার করে দেখাবে যে এই টাকাটা বেশি দিছে
                            <div className="text-sm font-black text-emerald-600 dark:text-emerald-400" title="অতিরিক্ত পরিশোধিত (এডজাস্টমেন্ট প্রয়োজন)">
                              +৳{Math.abs(group.totalDue).toLocaleString('bn-BD')}
                            </div>
                          ) : (
                            // আর যদি সমান সমান হয় তাহলে কোন কিছুই দেখাবে না বকেআর জায়গায়
                            <span className="text-slate-300 dark:text-slate-700 text-xs font-semibold">—</span>
                          )}
                        </td>

                        {/* অ্যাকশন / জমা বা ফেরত (Separate column) */}
                        <td className="py-4 px-6 text-center">
                          {group.totalDue > 0 && (can('finance.collect') || can('finance.manual_paid')) ? (
                            <button
                              onClick={() => {
                                if (group.gravId) {
                                  setSelectedStudent({
                                    _id: group.gravId._id || (group.gravId as any),
                                    name: group.gravId.name,
                                    gravId: group.gravId.gravId,
                                    phone: group.gravId.phone,
                                  });
                                }
                                if (group.batchId) {
                                  setCollectBatchId(group.batchId._id || (group.batchId as any));
                                }
                                setCollectAmount(group.totalDue || 0);
                                setIsCollectModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200/60 dark:border-emerald-800/60 transition-colors cursor-pointer"
                              title="বকেয়া কিস্তি গ্রহণ করুন"
                            >
                              <PlusCircle className="w-3.5 h-3.5" /> {can('finance.collect') ? 'বকেয়া জমা' : 'বকেয়া পরিচালনা'}
                            </button>
                          ) : group.totalDue < 0 && can('finance.refund') ? (
                            <button
                              onClick={() => {
                                setRefundTargetGroup(group);
                                setRefundAmount(Math.abs(group.totalDue));
                                setRefundError('');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/70 hover:bg-amber-100 text-amber-700 dark:text-amber-300 text-xs font-bold border border-amber-200/60 dark:border-amber-800/60 transition-colors cursor-pointer"
                              title="অতিরিক্ত টাকা শিক্ষার্থীকে ব্যাক / ফেরত দিন"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> ফেরত দিন
                            </button>
                          ) : (
                            <span className="text-slate-300 dark:text-slate-700 text-xs">—</span>
                          )}
                        </td>

                        {/* Receipt Button (Separate column) */}
                        <td className="py-4 px-6 text-center">
                          {group.totalAmountPaid > 0 ? (
                            <button
                              onClick={() => handleOpenReceiptWithHistory(group)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 text-orange-700 dark:text-orange-300 text-xs font-bold border border-orange-200/60 dark:border-orange-800/60 transition-colors cursor-pointer"
                              title="মানি রিসিট দেখুন ও প্রিন্ট করুন"
                            >
                              <Printer className="w-3.5 h-3.5" /> রিসিট
                            </button>
                          ) : (
                            <span className="text-slate-300 dark:text-slate-700 text-xs">—</span>
                          )}
                        </td>

                        {/* Details Button */}
                        <td className="py-4 px-6 text-center">
                          <button
                            onClick={() => handleOpenDetailsWithHistory(group)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#151921] hover:bg-slate-200 dark:hover:bg-[#1c222d] text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200/70 dark:border-[#262b34] transition-colors cursor-pointer shadow-2xs"
                            title="শিক্ষার্থী ও পেমেন্ট হিস্ট্রি দেখুন"
                          >
                            {loadingHistoryKey === group.key ? (
                              <RefreshCw className="w-3.5 h-3.5 text-orange-500 animate-spin" />
                            ) : (
                              <Eye className="w-3.5 h-3.5 text-orange-500" />
                            )} Details
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="p-4 bg-slate-50/60 dark:bg-[#151921]/40 border-t border-slate-200/80 dark:border-[#262b34] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 font-medium">
              সর্বমোট <strong className="text-slate-900 dark:text-white">{totalCount}</strong> টি রেকর্ডের মধ্যে{' '}
              পৃষ্ঠা <strong className="text-orange-600 dark:text-orange-400">{currentPage}</strong> / {totalPages || 1}
            </span>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || loading}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#262b34] bg-white dark:bg-[#111318] text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-50 dark:hover:bg-[#151921] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> পূর্ববর্তী
              </button>

              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || loading}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#262b34] bg-white dark:bg-[#111318] text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-50 dark:hover:bg-[#151921] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                পরবর্তী <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

      </div>

      {/* Collect Due Payment Modal */}
      {isCollectModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#111318] rounded-3xl shadow-2xl border border-slate-200 dark:border-[#262b34] max-w-lg w-full p-6 sm:p-8 overflow-y-auto max-h-[90vh]">
            <h2 className="text-xl font-black text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <PlusCircle className="w-5 h-5 text-orange-500" />
              পেমেন্ট / বকেয়া কিস্তি গ্রহণ
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
              শিক্ষার্থীর বকেয়া বা নতুন পেমেন্ট ম্যানুয়ালি এন্ট্রি করুন এবং রিসিট তৈরি করুন।
            </p>

            {collectError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 text-rose-600 text-xs font-semibold">
                {collectError}
              </div>
            )}

            <form onSubmit={canCollectPayment ? handleCollectPaymentSubmit : (event) => event.preventDefault()} className="space-y-4">
              {/* Select Student */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  শিক্ষার্থী নির্বাচন করুন <span className="text-rose-500">*</span>
                </label>
                {selectedStudent ? (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-orange-50/70 dark:bg-orange-950/40 border border-orange-200/80 dark:border-orange-800/60 text-xs">
                    <div>
                      <span className="font-extrabold text-orange-700 dark:text-orange-300">
                        {selectedStudent.name}
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 ml-2">
                        #{selectedStudent.gravId}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedStudent(null)}
                      className="text-xs text-rose-500 hover:underline font-bold"
                    >
                      পরিবর্তন
                    </button>
                  </div>
                ) : (
                  <div>
                    <input
                      type="text"
                      placeholder="নাম, ফোন বা Grav ID লিখে খুঁজুন..."
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500 mb-2"
                    />
                    <div className="max-h-36 overflow-y-auto space-y-1 divide-y divide-slate-100 dark:divide-[#262b34] border border-slate-200 dark:border-[#262b34] rounded-xl p-1">
                      {filteredStudentsForSelect.length === 0 ? (
                        <div className="text-xs text-slate-400 p-2 text-center">
                          কোনো শিক্ষার্থী পাওয়া যায়নি
                        </div>
                      ) : (
                        filteredStudentsForSelect.map((s) => (
                          <div
                            key={s._id}
                            onClick={() => setSelectedStudent(s)}
                            className="p-2 hover:bg-slate-100 dark:hover:bg-[#151921] cursor-pointer rounded-lg text-xs flex items-center justify-between"
                          >
                            <span className="font-bold text-slate-900 dark:text-white">
                              {s.name}
                            </span>
                            <span className="font-mono text-slate-400">#{s.gravId}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Batch Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  ব্যাচ নির্বাচন (যদি কোনো নির্দিষ্ট ব্যাচের ফি হয়)
                </label>
                <select
                  value={collectBatchId}
                  onChange={(e) => {
                    const bId = e.target.value;
                    setCollectBatchId(bId);
                    if (selectedStudent && bId) {
                      const matched = groupedPayments.find((g) => {
                        const sId = g.gravId?._id || (g.gravId as any);
                        const studentMatches = sId === selectedStudent._id || g.gravId?.gravId === selectedStudent.gravId;
                        const batId = g.batchId?._id || (g.batchId as any);
                        return studentMatches && batId === bId;
                      });
                      if (matched && matched.totalDue > 0) {
                        setCollectAmount(matched.totalDue);
                      }
                    }
                  }}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="">-- ব্যাচ নির্বাচন করুন (ঐচ্ছিক) --</option>
                  {batches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Student Financial Preview (If selected) */}
              {selectedStudent && (() => {
                const matchedGroup = groupedPayments.find((g) => {
                  const sId = g.gravId?._id || (g.gravId as any);
                  const studentMatches = sId === selectedStudent._id || g.gravId?.gravId === selectedStudent.gravId;
                  const batId = g.batchId?._id || (g.batchId as any);
                  return studentMatches && (!collectBatchId || batId === collectBatchId);
                });

                if (!matchedGroup) return null;

                const isExcess = matchedGroup.totalDue < 0;
                const isDue = matchedGroup.totalDue > 0;

                return (
                  <div className={`p-3 rounded-2xl border text-xs flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between transition-all ${
                    isExcess
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : isDue
                      ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      : 'bg-slate-50 dark:bg-[#151921] border-slate-200 dark:border-[#262b34] text-slate-700 dark:text-slate-300'
                  }`}>
                    <div>
                      <div className="font-extrabold flex items-center gap-1.5">
                        <span>মোট পরিশোধিত: ৳{matchedGroup.totalAmountPaid.toLocaleString('bn-BD')}</span>
                        {matchedGroup.latestPayment.totalFee ? (
                          <span className="text-[11px] opacity-75">(কোর্স ফি: ৳{matchedGroup.latestPayment.totalFee.toLocaleString('bn-BD')})</span>
                        ) : null}
                      </div>
                      <div className="text-[11px] mt-0.5">
                        {isExcess ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            • অতিরিক্ত জমা রয়েছে: +৳{Math.abs(matchedGroup.totalDue).toLocaleString('bn-BD')} (এডজাস্টযোগ্য)
                          </span>
                        ) : isDue ? (
                          <span className="font-bold text-rose-600 dark:text-rose-400">
                            • অবশিষ্ট বকেয়া: ৳{matchedGroup.totalDue.toLocaleString('bn-BD')}
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">
                            • কোনো বকেয়া বা অতিরিক্ত টাকা নেই (সম্পূর্ণ পরিশোধিত)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-2">
                      {isDue && canCollectPayment && (
                        <button
                          type="button"
                          onClick={() => setCollectAmount(matchedGroup.totalDue)}
                          className="text-[11px] font-black underline hover:opacity-80 cursor-pointer text-rose-700 dark:text-rose-300"
                        >
                          বকেয়া বসান
                        </button>
                      )}
                      {matchedGroup.totalDue !== 0 && can('finance.manual_paid') && (
                        <button
                          type="button"
                          disabled={togglingPaidKey === matchedGroup.key}
                          onClick={() => handleToggleManualPaid(matchedGroup)}
                          className={`rounded-lg px-2.5 py-1.5 text-[10px] font-black transition-all disabled:opacity-50 ${
                            matchedGroup.latestPayment.isManualPaid
                              ? 'border border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {togglingPaidKey === matchedGroup.key
                            ? 'আপডেট হচ্ছে...'
                            : matchedGroup.latestPayment.isManualPaid
                            ? 'পেইড প্রত্যাহার করুন'
                            : 'পেইড করে দিন'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {canCollectPayment && <>
              {/* Amount & Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    পরিশোধিত টাকার পরিমাণ (৳) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                    placeholder="টাকার পরিমাণ লিখুন"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    পেমেন্ট মাধ্যম
                  </label>
                  <select
                    value={collectMethod}
                    onChange={(e) => setCollectMethod(e.target.value as any)}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    <option value="cash">💵 সরাসরি ক্যাশ (Cash)</option>
                    <option value="bkash">📱 পার্সোনাল বিকাশ (bKash)</option>
                    <option value="nagad">📱 নগদ (Nagad)</option>
                    <option value="rocket">📱 রকেট (Rocket)</option>
                    <option value="bank_transfer">🏦 ব্যাংক ট্রান্সফার (Bank)</option>
                    <option value="other">অন্যান্য (Other)</option>
                  </select>
                </div>
              </div>

              {/* TrxID & Sender Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    TrxID / রেফারেন্স নং (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={collectTrxId}
                    onChange={(e) => setCollectTrxId(e.target.value)}
                    placeholder="যেমন: 8X7A... বা রিসিট নং"
                    className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    প্রেরকের ফোন বা ব্যাংক হিসাব নং (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={collectSender}
                    onChange={(e) => setCollectSender(e.target.value)}
                    placeholder="যেমন: 01712..."
                    className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>

              {/* Document / Slip URL & Upload */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    ডকুমেন্ট বা স্লিপ ফাইল (ঐচ্ছিক)
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">
                    সরাসরি ফাইল আপলোড অথবা লিংক
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <input
                    type="url"
                    value={collectDocUrl}
                    onChange={(e) => setCollectDocUrl(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="flex-1 px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500 font-mono"
                  />

                  <FileUploadField
                    label="Payment document"
                    selectedFile={selectedCollectDoc}
                    onFileChange={(file) => { setSelectedCollectDoc(file); if (file) setCollectDocUrl(''); }}
                    accept="image/*,.pdf,.doc,.docx"
                    maxSizeMb={20}
                    disabled={uploadingCollectDoc}
                  />
                </div>

                {collectDocSuccess && (
                  <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-1.5">
                    {collectDocSuccess}
                  </p>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  মন্তব্য
                </label>
                <input
                  type="text"
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  placeholder="যেমন: ২য় কিস্তি আদায়..."
                  className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              </>}

              {/* Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-[#262b34]">
                <button
                  type="button"
                  onClick={() => setIsCollectModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-[#262b34] text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#151921] transition-colors"
                >
                  বাতিল
                </button>
                {canCollectPayment && (
                  <button
                    type="submit"
                    disabled={collectSubmitting}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 text-white text-xs font-extrabold shadow-md shadow-orange-950/25 transition-all disabled:opacity-60 cursor-pointer"
                  >
                    {collectSubmitting ? 'পেমেন্ট জমা হচ্ছে...' : 'পেমেন্ট নিশ্চিত করুন ও রিসিট দিন'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Refund / Excess Payment Adjustment Modal */}
      {refundTargetGroup && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#111318] rounded-3xl shadow-2xl border border-slate-200 dark:border-[#262b34] max-w-lg w-full p-6 sm:p-8 overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-amber-500" />
                অতিরিক্ত টাকা রিফান্ড / ফেরত প্রদান
              </h2>
              <button
                type="button"
                onClick={() => setRefundTargetGroup(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
              শিক্ষার্থী কোর্স ফি থেকে অতিরিক্ত টাকা পরিশোধ করে থাকলে তা এখান থেকে রিফান্ড এন্ট্রি করুন। এর ফলে বকেয়া ও ফাইন্যান্স স্বয়ংক্রিয়ভাবে ব্যালেন্সড হয়ে যাবে।
            </p>

            {/* Target Student & Fee Summary */}
            <div className="mb-5 p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <div>
                  <span className="font-extrabold text-amber-900 dark:text-amber-200 block text-sm">
                    {refundTargetGroup.gravId?.name || 'অজ্ঞাত শিক্ষার্থী'}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 text-[11px]">
                    #{refundTargetGroup.gravId?.gravId || 'N/A'} • {refundTargetGroup.batchId?.name || 'ব্যাচ'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">কোর্স ফি</span>
                  <span className="font-black text-slate-900 dark:text-white text-xs">
                    ৳{(refundTargetGroup.latestPayment.totalFee || 0).toLocaleString('bn-BD')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-amber-200/60 dark:border-amber-800/60">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">মোট পরিশোধিত:</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    ৳{refundTargetGroup.totalAmountPaid.toLocaleString('bn-BD')}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-amber-700 dark:text-amber-300 block font-bold">
                    সর্বোচ্চ ফেরতযোগ্য:
                  </span>
                  <span className="font-black text-emerald-600 dark:text-emerald-400">
                    ৳{Math.abs(refundTargetGroup.totalDue).toLocaleString('bn-BD')}
                  </span>
                </div>
              </div>
            </div>

            {refundError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 text-rose-600 text-xs font-semibold">
                {refundError}
              </div>
            )}

            <form onSubmit={handleRefundSubmit} className="space-y-4">
              {/* Refund Amount & Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    ফেরতের পরিমাণ (৳) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={Math.abs(refundTargetGroup.totalDue)}
                    required
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    placeholder="যেমন: ৪০০"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                  />
                  <span className="text-[10px] text-slate-400 mt-1 block">
                    (সর্বোচ্চ ৳{Math.abs(refundTargetGroup.totalDue).toLocaleString('bn-BD')})
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    ফেরত দেওয়ার মাধ্যম
                  </label>
                  <select
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as any)}
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    <option value="cash">💵 সরাসরি ক্যাশ ফেরত (Cash)</option>
                    <option value="bkash">📱 বিকাশ সেন্ট (bKash)</option>
                    <option value="nagad">📱 নগদ (Nagad)</option>
                    <option value="rocket">📱 রকেট (Rocket)</option>
                    <option value="bank_transfer">🏦 ব্যাংক ট্রান্সফার (Bank)</option>
                    <option value="other">অন্যান্য (Other)</option>
                  </select>
                </div>
              </div>

              {/* TrxID & Receiver Account */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    TrxID / রেফারেন্স নং (যদি থাকে)
                  </label>
                  <input
                    type="text"
                    value={refundTrxId}
                    onChange={(e) => setRefundTrxId(e.target.value)}
                    placeholder="যেমন: BKASH9X7..."
                    className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    শিক্ষার্থীর ফোন / একাউন্ট নং
                  </label>
                  <input
                    type="text"
                    value={refundSender}
                    onChange={(e) => setRefundSender(e.target.value)}
                    placeholder="যেমন: 01712..."
                    className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>

              {/* Refund Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  ফেরতের কারণ বা মন্তব্য
                </label>
                <input
                  type="text"
                  value={refundNotes}
                  onChange={(e) => setRefundNotes(e.target.value)}
                  placeholder="যেমন: কম টাকার কোর্সে শিফট করায় অতিরিক্ত টাকা ফেরত দেওয়া হলো"
                  className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-[#262b34]">
                <button
                  type="button"
                  onClick={() => setRefundTargetGroup(null)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-[#262b34] text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#151921] transition-colors"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={refundSubmitting}
                  className="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shadow-md transition-all disabled:opacity-60 cursor-pointer flex items-center gap-2"
                >
                  {refundSubmitting ? 'প্রসেসিং হচ্ছে...' : 'টাকা ফেরত নিশ্চিত করুন ও ভাউচার রিসিট দিন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Money Receipt View Modal */}
      <MoneyReceiptModal
        isOpen={!!activeReceipt}
        onClose={() => {
          setActiveReceipt(null);
          setActiveReceiptPayments([]);
        }}
        data={activeReceipt}
        allPayments={activeReceiptPayments}
      />

      {/* Student Details & Payment History Modal */}
      {activeDetailsGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#111318] rounded-3xl border border-slate-200 dark:border-[#262b34] shadow-2xl w-full max-w-2xl overflow-hidden max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-[#262b34] bg-slate-50/50 dark:bg-[#151921]/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-orange-50 dark:bg-orange-950/70 border border-orange-200 dark:border-orange-800 flex items-center justify-center text-orange-600 dark:text-orange-400">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    শিক্ষার্থী ও পেমেন্ট বিবরণী
                  </h3>
                  <p className="text-xs text-slate-400">
                    শিক্ষার্থীর মৌলিক তথ্য এবং এই ব্যাচে প্রদানের যাবতীয় হিস্ট্রি
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveDetailsGroup(null)}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-xl hover:bg-slate-100 dark:hover:bg-[#151921] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-6 overflow-y-auto">
              {/* Basic Student Info Card */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#151921] border border-slate-200/80 dark:border-[#262b34] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {activeDetailsGroup.gravId?.name || 'অজ্ঞাত শিক্ষার্থী'}
                    </h4>
                    <span className="font-mono text-xs font-bold text-orange-600 dark:text-orange-400">
                      Grav ID: #{activeDetailsGroup.gravId?.gravId || 'N/A'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                      ব্যাচ ও কোর্স
                    </span>
                    <span className="text-sm font-extrabold text-slate-800 dark:text-slate-200">
                      {activeDetailsGroup.batchId?.name || '—'}
                    </span>
                    {activeDetailsGroup.courseId?.title && (
                      <span className="text-xs text-slate-400 block truncate max-w-xs">
                        {activeDetailsGroup.courseId.title}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/60 dark:border-[#262b34] text-xs">
                  {activeDetailsGroup.gravId?.phone && (
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>{activeDetailsGroup.gravId.phone}</span>
                    </div>
                  )}
                  {activeDetailsGroup.gravId?.email && (
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      <span>{activeDetailsGroup.gravId.email}</span>
                    </div>
                  )}
                  {activeDetailsGroup.gravId?.studentDetails?.schoolOrCollege && (
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>প্রতিষ্ঠান: {activeDetailsGroup.gravId.studentDetails.schoolOrCollege}</span>
                    </div>
                  )}
                  {activeDetailsGroup.gravId?.studentDetails?.gradeLevel && (
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                      <span>শ্রেণি: {activeDetailsGroup.gravId.studentDetails.gradeLevel}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Total Financial Summary Cards */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/60">
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 block">
                    সর্বমোট পরিশোধিত টাকা
                  </span>
                  <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                    ৳{activeDetailsGroup.totalAmountPaid.toLocaleString('bn-BD')}
                  </span>
                  <span className="text-[11px] text-emerald-600/80 font-medium">
                    মোট {activeDetailsGroup.payments.filter((p) => p.amountPaid > 0).length} টি কিস্তিতে
                  </span>
                </div>

                <div className={`p-3.5 rounded-2xl border flex flex-col justify-between ${
                  activeDetailsGroup.totalDue < 0
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200/70 dark:border-emerald-800/60'
                    : activeDetailsGroup.totalDue === 0
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200/60 dark:border-emerald-800/50'
                    : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200/70 dark:border-rose-800/60'
                }`}>
                  <div>
                    <span className={`text-xs font-bold block ${
                      activeDetailsGroup.totalDue <= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                    }`}>
                      {activeDetailsGroup.totalDue < 0
                        ? 'অতিরিক্ত পরিশোধিত (এডজাস্টমেন্ট)'
                        : activeDetailsGroup.totalDue === 0
                        ? 'পেমেন্ট অবস্থা'
                        : 'বর্তমান অবশিষ্ট বকেয়া'}
                    </span>
                    <span className={`text-xl font-black mt-1 block ${
                      activeDetailsGroup.totalDue <= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}>
                      {activeDetailsGroup.totalDue < 0
                        ? `+৳${Math.abs(activeDetailsGroup.totalDue).toLocaleString('bn-BD')}`
                        : activeDetailsGroup.totalDue > 0
                        ? `৳${activeDetailsGroup.totalDue.toLocaleString('bn-BD')}`
                        : 'সম্পূর্ণ পরিশোধিত'}
                    </span>
                  </div>

                  <div className={`mt-2 pt-2 border-t flex items-center justify-between ${
                    activeDetailsGroup.totalDue <= 0 ? 'border-emerald-200/50 dark:border-emerald-800/50' : 'border-rose-200/50 dark:border-rose-800/50'
                  }`}>
                    <span className="text-[10px] font-bold text-slate-500">
                      {activeDetailsGroup.totalDue === 0
                        ? '✓ কোনো বকেয়া নেই'
                        : activeDetailsGroup.latestPayment.isManualPaid
                        ? '✓ ম্যানুয়ালি পেইড'
                        : activeDetailsGroup.totalDue < 0
                        ? 'রিফান্ড / এডজাস্টযোগ্য'
                        : 'বকেয়া কাউন্ট হচ্ছে'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeDetailsGroup.totalDue < 0 && can('finance.refund') && (
                        <button
                          type="button"
                          onClick={() => {
                            setRefundTargetGroup(activeDetailsGroup);
                            setRefundAmount(Math.abs(activeDetailsGroup.totalDue));
                            setRefundError('');
                          }}
                          className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-amber-500 hover:bg-amber-600 text-white transition-all cursor-pointer shadow-2xs flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> টাকা ফেরত দিন
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Individual Payment History List */}
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-orange-500" /> পেমেন্ট কিস্তি হিস্ট্রি ({activeDetailsGroup.payments.length} টি)
                  </span>
                  {loadingHistoryKey && (
                    <span className="text-[11px] text-orange-500 flex items-center gap-1 font-normal lowercase">
                      <RefreshCw className="w-3 h-3 animate-spin" /> সব কিস্তি লোড হচ্ছে...
                    </span>
                  )}
                </h4>

                <div className="space-y-2.5">
                  {activeDetailsGroup.payments.map((p, idx) => {
                    const payDateStr = p.paidAt || p.createdAt
                      ? formatBDDate(p.paidAt || p.createdAt || '', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—';

                    return (
                      <div
                        key={p._id || idx}
                        className="p-3.5 rounded-2xl border border-slate-200/70 dark:border-[#262b34] bg-white dark:bg-[#151921] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-orange-600 dark:text-orange-400">
                              {p.receiptNo}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              • {payDateStr}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-slate-100 dark:bg-[#111318] text-[11px]">
                              {p.paymentMethod === 'bkash'
                                ? '📱 বিকাশ'
                                : p.paymentMethod === 'bank_transfer'
                                ? '🏦 ব্যাংক'
                                : p.paymentMethod === 'nagad'
                                ? '📱 নগদ'
                                : '💵 ক্যাশ'}
                            </span>
                            {p.transactionId && (
                              <span className="font-mono text-[11px] text-slate-500">
                                TrxID: {p.transactionId}
                              </span>
                            )}
                            {p.senderNumber && (
                              <span className="font-mono text-[11px] text-slate-500">
                                Sender: {p.senderNumber}
                              </span>
                            )}
                          </div>

                          {p.notes && (
                            <p className="text-[11px] text-slate-500 italic mt-1">
                              মন্তব্য: {p.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-[#262b34]">
                          <div className="text-right">
                            <span className="text-base font-black text-emerald-600 dark:text-emerald-400 block">
                              ৳{p.amountPaid?.toLocaleString('bn-BD')}
                            </span>
                            {p.dueAmount !== undefined && (
                              <span className="text-[10px] text-slate-400 font-medium block">
                                এই কিস্তির পর বকেয়া: ৳{p.dueAmount.toLocaleString('bn-BD')}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {p.amountPaid > 0 && (
                              <button
                                onClick={() => {
                                  setActiveDetailsGroup(null);
                                  setActiveReceipt(p);
                                  setActiveReceiptPayments([p]);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-orange-50 dark:bg-orange-950/70 hover:bg-orange-100 text-orange-700 dark:text-orange-300 text-xs font-bold border border-orange-200/60 dark:border-orange-800/60 transition-colors cursor-pointer"
                                title="শুধুমাত্র এই কিস্তির রিসিট দেখুন"
                              >
                                <Printer className="w-3 h-3" /> রিসিট
                              </button>
                            )}

                            {p._id && !p._id.startsWith('due_') && can('finance.delete') && (
                              <button
                                disabled={deletingPaymentId === p._id}
                                onClick={() => handleDeletePayment(p._id, p.receiptNo, p.amountPaid || 0)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-bold border border-rose-200/60 dark:border-rose-800/60 transition-colors cursor-pointer disabled:opacity-50"
                                title="ভুল ট্রানজ্যাকশনটি মুছে ফেলুন"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{deletingPaymentId === p._id ? 'মুছছে...' : 'ডিলিট'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-[#262b34] bg-slate-50/50 dark:bg-[#151921]/60 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                Grav ID: #{activeDetailsGroup.gravId?.gravId || 'N/A'}
              </span>
              <button
                type="button"
                onClick={() => setActiveDetailsGroup(null)}
                className="px-5 py-2 rounded-xl bg-slate-200 dark:bg-[#151921] hover:bg-slate-300 dark:hover:bg-[#1c222d] text-slate-800 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generic confirm dialog (non-blocking, replaces window.confirm()) */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.25)] dark:border-[#262b34] dark:bg-[#111318]">
            <div className="flex items-start gap-3 border-b border-slate-100 bg-rose-50/80 px-6 py-5 dark:border-[#262b34] dark:bg-rose-950/20">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300"><AlertCircle className="h-5 w-5" /></div>
              <div><p className="text-[11px] font-black uppercase tracking-[0.16em] text-rose-600 dark:text-rose-300">নিশ্চিতকরণ</p><h3 className="mt-1 text-base font-black leading-6 text-slate-900 dark:text-white">আপনি কি নিশ্চিত?</h3></div>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm font-bold leading-6 text-slate-800 dark:text-slate-100">{confirmDialog.message.split('\n\n')[0]}</p>
              {confirmDialog.message.split('\n\n').slice(1).map((part, index) => <p key={index} className="mt-3 whitespace-pre-line text-xs font-medium leading-6 text-slate-500 dark:text-slate-400">{part}</p>)}
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4 dark:border-[#262b34] dark:bg-[#151921]">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:border-[#343a46] dark:bg-[#111318] dark:text-slate-200 dark:hover:bg-[#1c222d]"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action();
                }}
                className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-rose-700"
              >
                নিশ্চিত করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
