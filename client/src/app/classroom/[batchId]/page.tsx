'use client';

import React, { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useSiteSettings } from '@/context/SiteSettingsContext';
import {
  Users,
  MessageSquare,
  Megaphone,
  Video,
  Send,
  Pin,
  Clock,
  ArrowLeft,
  Calendar,
  Sparkles,
  ExternalLink,
  PlusCircle,
  GraduationCap,
  ShieldCheck,
  CheckCircle2,
  Mail,
  User,
  AlertCircle,
  RefreshCw,
  FileText,
  UserMinus,
  Trash2,
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  Award,
  ArrowRight,
  Clipboard,
  ClipboardCheck,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/common/UserAvatar';
import { LiveKitClassroomModal } from '@/components/classroom/LiveKitClassroomModal';
import { ClassroomAttendanceTab } from '@/components/classroom/ClassroomAttendanceTab';
import { hasPermission, PERMISSIONS } from '@/lib/permissions';

interface BatchInfo {
  _id: string;
  name: string;
  status: string;
  scheduleText?: string;
  meetingUrl?: string;
  courseId: {
    _id: string;
    title: string;
    gradeLevel: string;
    subject: string;
  };
  assignedTeachers: {
    _id: string;
    name: string;
    email: string;
    avatarUrl?: string;
  }[];
}

interface MemberUser {
  _id: string;
  gravId?: string;
  name: string;
  email?: string;
  role: string;
  phone?: string;
  avatarUrl?: string;
  createdAt?: string;
}

interface AnnouncementItem {
  _id: string;
  title: string;
  content: string;
  authorName: string;
  authorRole: string;
  isPinned: boolean;
  emailSentCount: number;
  createdAt: string;
}

interface DiscussionMsg {
  _id: string;
  senderName: string;
  senderRole: string;
  senderAvatar?: string;
  message: string;
  createdAt: string;
}
interface ClassroomMaterial { id: string; title: string; url: string; category: string; }

export const dynamic = 'force-dynamic';

export default function BatchClassroomPage({
  params,
}: {
  params: Promise<{ batchId: string }>;
}) {
  const resolvedParams = use(params);
  const batchId = resolvedParams.batchId;
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { isFeatureEnabled } = useSiteSettings();

  // Start with a simple classroom home; detailed areas remain available as tabs.
  const [activeTab, setActiveTab] = useState<'home' | 'discussion' | 'announcements' | 'members' | 'materials' | 'attendance'>('home');
  const [materials, setMaterials] = useState<ClassroomMaterial[]>([]);
  const [materialsLoading, setMaterialsLoading] = useState(false);

  const [batch, setBatch] = useState<BatchInfo | null>(null);
  const [memberCounts, setMemberCounts] = useState<{
    teachersCount: number;
    studentsCount: number;
    totalMembers: number;
  }>({ teachersCount: 0, studentsCount: 0, totalMembers: 0 });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (activeTab !== 'materials' || materials.length) return;
    let active = true;
    setMaterialsLoading(true);
    api.get(`/batches/${batchId}/assignments`).then((response) => {
      const items = response.data?.data?.assignments || response.data?.assignments || response.data?.data || [];
      const next = (Array.isArray(items) ? items : []).filter((item: any) => item.attachmentUrl).map((item: any) => ({ id: item._id, title: item.title || 'Assignment document', url: item.attachmentUrl, category: 'Assignment' }));
      if (active) setMaterials(next);
    }).catch(() => { if (active) setMaterials([]); }).finally(() => { if (active) setMaterialsLoading(false); });
    return () => { active = false; };
  }, [activeTab, batchId, materials.length]);

  // Discussions State
  const [messages, setMessages] = useState<DiscussionMsg[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Announcements State
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [showAnnounceModal, setShowAnnounceModal] = useState(false);
  const [announceForm, setAnnounceForm] = useState({ title: '', content: '', isPinned: false });
  const [submittingAnnounce, setSubmittingAnnounce] = useState(false);
  const [announceNotice, setAnnounceNotice] = useState('');

  // Members State
  const [members, setMembers] = useState<{ teachers: MemberUser[]; students: MemberUser[] }>({
    teachers: [],
    students: [],
  });
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [studentToRemove, setStudentToRemove] = useState<MemberUser | null>(null);
  const [removingStudent, setRemovingStudent] = useState(false);
  const [removeNotice, setRemoveNotice] = useState('');
  const [showEmailList, setShowEmailList] = useState(false);
  const [emailCopyNotice, setEmailCopyNotice] = useState('');

  // Shift Batch State
  const [studentToShift, setStudentToShift] = useState<MemberUser | null>(null);
  const [allBatchesForShift, setAllBatchesForShift] = useState<any[]>([]);
  const [loadingBatchesForShift, setLoadingBatchesForShift] = useState(false);
  const [selectedTargetBatchId, setSelectedTargetBatchId] = useState('');
  const [shiftingStudent, setShiftingStudent] = useState(false);
  const [isJitsiOpen, setIsJitsiOpen] = useState(false);

  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  const isTeacher = user?.role === 'teacher';
  const canManageClassroom = isAdmin || isTeacher || hasPermission(user, PERMISSIONS.EXAMS_MANAGE);
  const canViewStudentMembers = canManageClassroom;
  const batchEmails = Array.from(new Set(
    [...members.teachers, ...(canViewStudentMembers ? members.students : [])]
      .map((member) => member.email?.trim().toLowerCase())
      .filter((email): email is string => Boolean(email)),
  )).filter((email) => email !== user?.email?.trim().toLowerCase());

  const copyBatchEmails = async () => {
    if (!batchEmails.length) return;
    try {
      // YouTube Studio accepts the compact comma-separated recipient format.
      await navigator.clipboard.writeText(batchEmails.join(','));
      setEmailCopyNotice('YouTube-এর জন্য সব email কপি হয়েছে।');
    } catch {
      setEmailCopyNotice('কপি করা যায়নি। Email তালিকা select করে কপি করুন।');
    }
  };

  const loadOverview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/classrooms/${batchId}`);
      if (res.data?.success) {
        setBatch(res.data.data.batch);
        setMemberCounts(res.data.data.memberCounts);
      }
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.message || 'ক্লাসরুমের তথ্য লোড করতে ব্যর্থ হয়েছে');
    } finally {
      setLoading(false);
    }
  };

  const loadDiscussions = async () => {
    try {
      const res = await api.get(`/classrooms/${batchId}/discussions`);
      if (res.data?.success) {
        setMessages(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load discussions:', err);
    }
  };

  const loadAnnouncements = async () => {
    try {
      const res = await api.get(`/classrooms/${batchId}/announcements`);
      if (res.data?.success) {
        setAnnouncements(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load announcements:', err);
    }
  };

  const loadMembers = async () => {
    setLoadingMembers(true);
    try {
      const res = await api.get(`/classrooms/${batchId}/members`);
      if (res.data?.success) {
        setMembers({
          teachers: res.data.data.teachers || [],
          students: res.data.data.students || [],
        });
      }
    } catch (err) {
      console.error('Failed to load members:', err);
    } finally {
      setLoadingMembers(false);
      setMembersLoaded(true);
    }
  };

  useEffect(() => {
    if (!authLoading && !user) {
      router.push(`/login?redirect=/classroom/${batchId}`);
      return;
    }
    if (user && batchId) {
      setMembersLoaded(false);
      loadOverview();
      loadDiscussions();
      loadAnnouncements();
    }
  }, [batchId, user, authLoading]);

  useEffect(() => {
    if (activeTab === 'members' && !membersLoaded) {
      loadMembers();
    }
  }, [activeTab, membersLoaded]);

  const fetchBatchesForShift = async () => {
    setLoadingBatchesForShift(true);
    try {
      const res = await api.get('/batches');
      if (res.data?.success) {
        setAllBatchesForShift(res.data.data || []);
      }
    } catch (e) {
      console.error('Failed to load batches for shift:', e);
    } finally {
      setLoadingBatchesForShift(false);
    }
  };

  const handleOpenShiftModal = (student: MemberUser) => {
    setStudentToShift(student);
    setSelectedTargetBatchId('');
    fetchBatchesForShift();
  };

  const handleConfirmShiftStudent = async () => {
    if (!studentToShift || !selectedTargetBatchId) return;

    setShiftingStudent(true);
    try {
      const res = await api.post('/enrollments/shift', {
        gravId: studentToShift._id,
        currentBatchId: batchId,
        targetBatchId: selectedTargetBatchId,
      });

      if (res.data?.success) {
        setRemoveNotice(res.data.message || `${studentToShift.name} এর ব্যাচ সফলভাবে পরিবর্তন করা হয়েছে।`);
        setTimeout(() => setRemoveNotice(''), 6000);
        setStudentToShift(null);
        setSelectedTargetBatchId('');
        await loadMembers();
        await loadOverview();
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'ব্যাচ পরিবর্তন করতে সমস্যা হয়েছে।');
    } finally {
      setShiftingStudent(false);
    }
  };

  const handleConfirmRemoveStudent = async () => {
    if (!studentToRemove) return;
    setRemovingStudent(true);
    try {
      const res = await api.post('/enrollments/cancel', {
        batchId,
        gravId: studentToRemove._id,
      });

      if (res.data?.success) {
        setRemoveNotice(
          `${studentToRemove.name} কে এই ব্যাচ থেকে রিমুভ করা হয়েছে এবং যাবতীয় লেনদেন মুছে ফাইন্যান্স আপডেট করা হয়েছে।`
        );
        setTimeout(() => setRemoveNotice(''), 5000);
        // Refresh members list & overview counts
        await loadMembers();
        await loadOverview();
        setStudentToRemove(null);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'শিক্ষার্থীকে রিমুভ করা সম্ভব হয়নি।');
    } finally {
      setRemovingStudent(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || sendingMsg) return;

    setSendingMsg(true);
    try {
      const res = await api.post(`/classrooms/${batchId}/discussions`, {
        message: newMessage.trim(),
      });
      if (res.data?.success) {
        setMessages((prev) => [...prev, res.data.data]);
        setNewMessage('');
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'মেসেজ পাঠানো সম্ভব হয়নি');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announceForm.title.trim() || !announceForm.content.trim() || submittingAnnounce) return;

    setSubmittingAnnounce(true);
    setAnnounceNotice('');
    try {
      const res = await api.post(`/classrooms/${batchId}/announcements`, announceForm);
      if (res.data?.success) {
        setAnnouncements((prev) => [res.data.data, ...prev]);
        setShowAnnounceModal(false);
        setAnnounceForm({ title: '', content: '', isPinned: false });
        setAnnounceNotice('এনাউন্সমেন্ট সফলভাবে প্রকাশিত হয়েছে এবং সকল সদস্যের কাছে ইমেইল পাঠানো হয়েছে!');
        setTimeout(() => setAnnounceNotice(''), 6000);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'এনাউন্সমেন্ট তৈরি করা সম্ভব হয়নি');
    } finally {
      setSubmittingAnnounce(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0b0d12] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-600/10 border-2 border-orange-500/20 border-t-orange-600 animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">ক্লাসরুম লোড হচ্ছে...</p>
        </div>
      </div>
    );
  }

  if (error || !batch) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0b0d12] py-16 px-4">
        <div className="ga-card max-w-md mx-auto p-8 text-center">
          <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-4" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">প্রবেশাধিকার সংরক্ষিত</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
            {error || 'আপনি এই ক্লাসরুমের সদস্য নন। দয়া করে সংশ্লিষ্ট ব্যাচে এনরোল করুন।'}
          </p>
          <button
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 text-white text-xs font-bold shadow-md shadow-orange-950/25 transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>পূর্ববর্তী পাতায় ফিরে যান</span>
          </button>
        </div>
      </div>
    );
  }

  const roleBadge = (role: string) => {
    switch (role) {
      case 'superadmin':
      case 'admin':
        return (
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/60">
            এডমিন
          </span>
        );
      case 'teacher':
        return (
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/70 text-orange-700 dark:text-orange-300 border border-orange-200/60 dark:border-orange-800/60">
            শিক্ষক
          </span>
        );
      case 'guardian':
        return (
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60">
            অভিভাবক
          </span>
        );
      case 'employee':
        return (
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
            অফিস এমপ্লয়ি
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
            শিক্ষার্থী
          </span>
        );
    }
  };

  return (
    <div className="ga-page ga-classroom-page text-slate-900 dark:text-slate-100 transition-colors pb-16">
      
      <header className="border-b border-slate-200 bg-white dark:border-[#262b34] dark:bg-[#111318]">
        <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div className="border-l-4 border-orange-500 pl-4">
              <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-orange-600 dark:text-orange-400">Classroom</p>
              <h1 className="text-2xl font-black leading-tight tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                {batch.name}
              </h1>
              <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400 sm:text-sm">
                {batch.courseId?.title}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {batch.meetingUrl ? (
                <a
                  href={batch.meetingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-black text-white transition-colors hover:bg-emerald-700"
                  title="Google Meet-এ যোগ দিন"
                >
                  <Video className="w-4 h-4" />
                  <span>লাইভ ক্লাসে যোগ দিন</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsJitsiOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-black text-white transition-colors hover:bg-emerald-700"
                  title="সরাসরি লাইভ ক্লাসে যুক্ত হোন"
                >
                  <Video className="w-4 h-4" />
                  <span>লাইভ</span>
                </button>
              )}

              <Link
                href={`/classroom/${batchId}/exams`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-orange-300 hover:text-orange-600 dark:border-[#343a46] dark:bg-[#151921] dark:text-slate-200"
              >
                <FileText className="w-4 h-4" />
                <span>এক্সাম</span>
              </Link>

              {isFeatureEnabled('assignments', user?.role === 'superadmin') && <Link
                href={`/classroom/${batchId}/assignments`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-orange-300 hover:text-orange-600 dark:border-[#343a46] dark:bg-[#151921] dark:text-slate-200"
              >
                <Award className="w-4 h-4" />
                <span>অ্যাসাইনমেন্ট</span>
              </Link>}

              <Link
                href={`/classroom/${batchId}/marksheet`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-orange-300 hover:text-orange-600 dark:border-[#343a46] dark:bg-[#151921] dark:text-slate-200"
              >
                <Award className="w-4 h-4" />
                <span>মার্কশিট</span>
              </Link>

              <Link
                href={`/learn/${batchId}`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-orange-300 hover:text-orange-600 dark:border-[#343a46] dark:bg-[#151921] dark:text-slate-200"
              >
                <GraduationCap className="w-4 h-4" />
                <span>লেকচার</span>
              </Link>
            </div>
          </div>

          {announceNotice && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{announceNotice}</span>
            </div>
          )}
        </div>
      </header>

      {/* Classroom section navigation */}
      <div className="sticky top-16 z-20 border-b border-slate-200 bg-white/95 dark:border-[#262b34] dark:bg-[#111318]/95">
        <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 py-2 sm:px-6 lg:px-8">
          {[
            { key: 'home' as const, label: 'হোম', icon: BookOpen, count: null },
            { key: 'attendance' as const, label: 'উপস্থিতি', icon: ClipboardCheck, count: null },
            { key: 'discussion' as const, label: 'ডিসকাশন', icon: MessageSquare, count: messages.length },
            { key: 'announcements' as const, label: 'নোটিশ', icon: Megaphone, count: announcements.length },
            { key: 'materials' as const, label: 'Materials', icon: FileText, count: materials.length },
            {
              key: 'members' as const,
              label: canViewStudentMembers ? 'সদস্য' : 'শিক্ষকবৃন্দ',
              icon: Users,
              count: canViewStudentMembers ? memberCounts.totalMembers : (members.teachers.length || memberCounts.teachersCount),
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                title={tab.label}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-bold transition-colors ${
                  activeTab === tab.key
                    ? 'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#151921]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.count !== null && <span className="hidden sm:inline opacity-70">{tab.count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. MAIN TAB CONTENT CONTAINER */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">

        {/* ================= CLASSROOM HOME ================= */}
        {activeTab === 'materials' && (
          <section className="space-y-4">
            <div><h2 className="text-xl font-black text-slate-900 dark:text-white">Classroom Materials</h2><p className="mt-1 text-sm text-slate-500">এই classroom-এর uploaded PDF ও document এক জায়গায় দেখুন।</p></div>
            {materialsLoading ? <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 dark:bg-[#111318]">Materials লোড হচ্ছে...</div> : materials.length ? <div className="grid gap-3 sm:grid-cols-2">{materials.map((material) => <a key={material.id} href={material.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 hover:border-orange-400 hover:shadow-sm dark:border-[#262b34] dark:bg-[#111318]"><div className="rounded-xl bg-orange-50 p-2.5 text-orange-600 dark:bg-orange-950/40"><FileText className="h-5 w-5" /></div><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-800 dark:text-white">{material.title}</p><p className="mt-1 text-xs text-slate-500">{material.category} · PDF/Document</p></div><ExternalLink className="ml-auto h-4 w-4 shrink-0 text-slate-400" /></a>)}</div> : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-[#262b34] dark:bg-[#111318]">এখনো কোনো material upload করা হয়নি।</div>}
          </section>
        )}

        {activeTab === 'home' && (
          <div className="space-y-6">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">আপনার ক্লাসরুম</p>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-1">কী করতে চান?</h2>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <Link href={`/learn/${batchId}`} className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] p-4 sm:p-5 shadow-xs hover:shadow-lg hover:border-orange-400/80 dark:hover:border-orange-500/60 transition-all duration-300 flex flex-col justify-between">
                <BookOpen className="absolute -right-3 -bottom-3 w-24 h-24 text-slate-100 dark:text-slate-800/40 group-hover:text-orange-500/10 dark:group-hover:text-orange-500/15 group-hover:scale-110 group-hover:-rotate-6 transition-all duration-300 pointer-events-none" />
                <div className="relative z-10 flex items-center justify-between mb-4"><div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center border border-orange-100 dark:border-orange-900/50 group-hover:bg-orange-600 group-hover:text-white transition-colors"><BookOpen className="w-4 h-4" /></div><ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-orange-600 dark:group-hover:text-orange-400 group-hover:translate-x-0.5 transition-all" /></div>
                <span className="block text-sm font-bold text-slate-900 dark:text-white">লেকচার</span>
                <span className="block text-[11px] text-slate-500 mt-1">পড়াশোনা শুরু করুন</span>
              </Link>

              {isFeatureEnabled('assignments', user?.role === 'superadmin') && (
                <Link href={`/classroom/${batchId}/assignments`} className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] p-4 sm:p-5 shadow-xs hover:shadow-lg hover:border-emerald-400/80 dark:hover:border-emerald-500/60 transition-all duration-300 flex flex-col justify-between">
                  <Award className="absolute -right-3 -bottom-3 w-24 h-24 text-slate-100 dark:text-slate-800/40 group-hover:text-emerald-500/10 dark:group-hover:text-emerald-500/15 group-hover:scale-110 group-hover:-rotate-6 transition-all duration-300 pointer-events-none" />
                  <div className="relative z-10 flex items-center justify-between mb-4"><div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-100 dark:border-emerald-900/50 group-hover:bg-emerald-600 group-hover:text-white transition-colors"><Award className="w-4 h-4" /></div><ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all" /></div>
                  <span className="block text-sm font-bold text-slate-900 dark:text-white">অ্যাসাইনমেন্ট</span>
                  <span className="block text-[11px] text-slate-500 mt-1">কাজ জমা দিন</span>
                </Link>
              )}

              <Link href={`/classroom/${batchId}/exams`} className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] p-4 sm:p-5 shadow-xs hover:shadow-lg hover:border-amber-400/80 dark:hover:border-amber-500/60 transition-all duration-300 flex flex-col justify-between">
                <FileText className="absolute -right-3 -bottom-3 w-24 h-24 text-slate-100 dark:text-slate-800/40 group-hover:text-amber-500/10 dark:group-hover:text-amber-500/15 group-hover:scale-110 group-hover:-rotate-6 transition-all duration-300 pointer-events-none" />
                <div className="relative z-10 flex items-center justify-between mb-4"><div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-100 dark:border-amber-900/50 group-hover:bg-amber-600 group-hover:text-white transition-colors"><FileText className="w-4 h-4" /></div><ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all" /></div>
                <span className="block text-sm font-bold text-slate-900 dark:text-white">এক্সাম</span>
                <span className="block text-[11px] text-slate-500 mt-1">পরীক্ষা দিন</span>
              </Link>

              <Link href={`/classroom/${batchId}/marksheet`} className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] p-4 sm:p-5 shadow-xs hover:shadow-lg hover:border-purple-400/80 dark:hover:border-purple-500/60 transition-all duration-300 flex flex-col justify-between">
                <GraduationCap className="absolute -right-3 -bottom-3 w-24 h-24 text-slate-100 dark:text-slate-800/40 group-hover:text-purple-500/10 dark:group-hover:text-purple-500/15 group-hover:scale-110 group-hover:rotate-6 transition-all duration-300 pointer-events-none" />
                <div className="relative z-10 flex items-center justify-between mb-4"><div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center border border-purple-100 dark:border-purple-900/50 group-hover:bg-purple-600 group-hover:text-white transition-colors"><GraduationCap className="w-4 h-4" /></div><ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-purple-600 dark:group-hover:text-purple-400 group-hover:translate-x-0.5 transition-all" /></div>
                <span className="block text-sm font-bold text-slate-900 dark:text-white">মার্কশিট</span>
                <span className="block text-[11px] text-slate-500 mt-1">ফলাফল দেখুন</span>
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button onClick={() => setIsJitsiOpen(true)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-4 text-xs font-bold transition-colors">
                <Video className="w-4 h-4" /> লাইভ ক্লাস
              </button>
              <button onClick={() => setActiveTab('attendance')} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#111318] dark:hover:bg-[#151921] text-slate-800 dark:text-slate-200 border border-transparent dark:border-[#262b34] py-2.5 px-4 text-xs font-bold transition-colors">
                <ClipboardCheck className="w-4 h-4" /> উপস্থিতি
              </button>
              <button onClick={() => setActiveTab('announcements')} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#111318] dark:hover:bg-[#151921] text-slate-800 dark:text-slate-200 border border-transparent dark:border-[#262b34] py-2.5 px-4 text-xs font-bold transition-colors">
                <Megaphone className="w-4 h-4" /> নোটিশ
              </button>
              <button onClick={() => setActiveTab('members')} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#111318] dark:hover:bg-[#151921] text-slate-800 dark:text-slate-200 border border-transparent dark:border-[#262b34] py-2.5 px-4 text-xs font-bold transition-colors">
                <Users className="w-4 h-4" /> {canViewStudentMembers ? 'সদস্য' : 'শিক্ষকবৃন্দ'}
              </button>
            </div>
          </div>
        )}

        {/* ================= TAB 1: DISCUSSION GROUP ================= */}
        {activeTab === 'discussion' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* Left 8 Cols: Simple & Clean Chat Thread */}
            <div className="lg:col-span-8 rounded-3xl md:bg-white md:dark:bg-[#111318] md:border md:border-slate-200/90 md:dark:border-[#262b34] p-1 sm:p-3 md:p-6 md:shadow-sm flex flex-col h-[580px] sm:h-[640px] max-w-full overflow-hidden">
              
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-[#262b34] mb-4 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    ডিসকাশন
                  </h3>
                </div>
                <span className="text-[10px] sm:text-[11px] text-slate-400 shrink-0 text-right">
                  প্রশ্ন ও মতামত শেয়ার করুন
                </span>
              </div>

              {/* Message List */}
              <div className="flex-1 overflow-y-auto space-y-4 pr-1 min-w-0">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
                    <MessageSquare className="w-12 h-12 mb-2 opacity-40 text-orange-500" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-300">এখনো কোনো ডিসকাশন শুরু হয়নি</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      আপনার প্রথম বার্তা বা পড়া সম্পর্কিত প্রশ্ন নিচে লিখে পাঠান। শিক্ষক ও সহপাঠীরা মতামত দিতে পারবেন।
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe = msg.senderName === user?.name;
                    return (
                      <div
                        key={msg._id}
                        className={`flex gap-3 items-start ${isMe ? 'flex-row-reverse' : ''}`}
                      >
                        <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 flex items-center justify-center font-bold text-xs shrink-0">
                          {msg.senderName.slice(0, 2).toUpperCase()}
                        </div>

                        <div className={`max-w-[85%] sm:max-w-[75%] ${isMe ? 'items-end' : 'items-start'} flex flex-col min-w-0`}>
                          <div className="flex items-center gap-1.5 mb-1 text-[11px] flex-wrap">
                            <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                              {msg.senderName}
                            </span>
                            {roleBadge(msg.senderRole)}
                            <span className="text-[10px] text-slate-400 ml-1">
                              {new Date(msg.createdAt).toLocaleTimeString('bn-BD', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>

                          <div
                            className={`p-3.5 rounded-2xl text-xs leading-relaxed font-medium break-words max-w-full ${
                              isMe
                                ? 'bg-gradient-to-r from-orange-600 to-orange-700 text-white rounded-tr-xs shadow-xs'
                                : 'bg-slate-100 dark:bg-[#151921] text-slate-900 dark:text-slate-100 rounded-tl-xs'
                            }`}
                          >
                            {msg.message}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Message Input Box */}
              {(user?.role !== 'employee' || canManageClassroom) && <form onSubmit={handleSendMessage} className="pt-3 sm:pt-4 border-t border-slate-100 dark:border-[#262b34] mt-3 sm:mt-4 flex items-center gap-2 w-full min-w-0">
                <input
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="আপনার বার্তা বা প্রশ্ন লিখুন..."
                  className="flex-1 min-w-0 bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] rounded-2xl px-3 sm:px-4 py-2.5 sm:py-3 text-xs font-medium text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-orange-500 transition-colors"
                />
                <button
                  type="submit"
                  disabled={!newMessage.trim() || sendingMsg}
                  className="px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0 cursor-pointer"
                  title="পাঠান"
                >
                  <span className="hidden xs:inline sm:inline">পাঠান</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>}

            </div>

            {/* Right 4 Cols: Batch Quick Info & Instructor Card */}
            <div className="lg:col-span-4 space-y-4">
              
              {/* Routine Card */}
              <div className="group rounded-2xl md:bg-white md:dark:bg-[#111318] md:border md:border-slate-200/90 md:dark:border-[#262b34] p-4 shadow-xs hover:shadow-lg hover:border-orange-400/70 transition-all">
                <div className="flex items-center gap-2 mb-3">
                  <Clock className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    ক্লাস রুটিন
                  </h4>
                </div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-relaxed">
                  {batch.scheduleText || 'সাপ্তাহিক নিয়মিত শিডিউল অনুযায়ী ক্লাস পরিচালিত হয়।'}
                </p>
              </div>

              {/* Teachers Assigned */}
              <div className="group rounded-2xl md:bg-white md:dark:bg-[#111318] md:border md:border-slate-200/90 md:dark:border-[#262b34] p-4 shadow-xs hover:shadow-lg hover:border-orange-400/70 transition-all">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      দায়িত্বপ্রাপ্ত শিক্ষকবৃন্দ ({batch.assignedTeachers?.length || 0})
                    </h4>
                  </div>
                </div>

                <div className="space-y-3">
                  {batch.assignedTeachers?.map((t) => (
                    <div key={t._id} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#151921] border border-slate-100 dark:border-[#262b34]">
                      <div className="w-9 h-9 rounded-xl bg-orange-100 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 flex items-center justify-center font-bold text-xs shrink-0">
                        {t.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                          {t.name}
                        </span>
                        <span className="text-[11px] text-slate-400 block truncate">
                          {t.email}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Members Stats Pill */}
              <div className="group rounded-2xl md:bg-white md:dark:bg-[#111318] md:border md:border-slate-200/90 md:dark:border-[#262b34] p-4 shadow-xs hover:shadow-lg hover:border-emerald-400/70 transition-all flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                    {canViewStudentMembers ? 'মোট সদস্য' : 'কোর্স শিক্ষক'}
                  </span>
                  <span className="text-xl font-black text-slate-900 dark:text-white mt-0.5 block">
                    {canViewStudentMembers
                      ? `${memberCounts.totalMembers} জন`
                      : `${members.teachers.length || memberCounts.teachersCount} জন`}
                  </span>
                </div>
                <button
                  onClick={() => setActiveTab('members')}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#151921] dark:hover:bg-[#1c222d] text-xs font-bold text-orange-600 dark:text-orange-400 transition-colors"
                >
                  {canViewStudentMembers ? 'সদস্য দেখুন' : 'শিক্ষক দেখুন'}
                </button>
              </div>

            </div>

          </div>
        )}

        {/* ================= TAB 2: ANNOUNCEMENTS ================= */}
        {activeTab === 'announcements' && (
          <div className="space-y-6">
            
            {/* Header / New Announcement Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl md:bg-white md:dark:bg-[#111318] p-1 sm:p-3 md:p-5 md:border md:border-slate-200/90 md:dark:border-[#262b34] md:shadow-sm">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Megaphone className="w-5 h-5 text-orange-600 dark:text-orange-400" />
                  <span>ব্যাচ এনাউন্সমেন্ট ও নোটিশ</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  এখানে যেকোনো ঘোষণা প্রকাশ করলে ক্লাসরুমের প্রত্যেক সদস্যের কাছে সরাসরি ইমেইল নোটিফিকেশন পৌঁছে যায়।
                </p>
              </div>

              {canManageClassroom && <button
                onClick={() => setShowAnnounceModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 text-white text-xs font-bold shadow-xs active:scale-95 transition-all shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                <span>নতুন নোটিশ</span>
              </button>}
            </div>

            {/* Announcements List */}
            {announcements.length === 0 ? (
              <div className="bg-white dark:bg-[#111318] rounded-3xl p-12 text-center border border-slate-200/90 dark:border-[#262b34]">
                <Megaphone className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">বর্তমানে কোনো এনাউন্সমেন্ট নেই</h4>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  শিক্ষক বা শিক্ষার্থী যেকোনো গুরুত্বপূর্ণ নোটিশ এখানে ঘোষণা করতে পারেন।
                </p>
                {canManageClassroom && <button
                  onClick={() => setShowAnnounceModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 text-white text-xs font-bold transition-colors"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>নোটিশ দিন</span>
                </button>}
              </div>
            ) : (
              <div className="space-y-4">
                {announcements.map((a) => (
                  <div
                    key={a._id}
                      className={`rounded-2xl p-4 sm:p-5 bg-white dark:bg-[#111318] border transition-all hover:shadow-lg ${
                      a.isPinned
                        ? 'border-orange-400 dark:border-orange-700 shadow-md ring-1 ring-orange-500/20'
                        : 'border-slate-200/90 dark:border-[#262b34] shadow-xs'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        {a.isPinned && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800">
                            <Pin className="w-3 h-3" /> পিন করা
                          </span>
                        )}
                        <h4 className="text-base font-bold text-slate-900 dark:text-white">
                          {a.title}
                        </h4>
                      </div>

                      <div className="flex items-center gap-3 text-xs text-slate-400">
                        <span className="flex items-center gap-1">
                          <Mail className="w-3.5 h-3.5 text-emerald-500" />
                          <span>ইমেইল ব্রডকাস্ট হয়েছে ({a.emailSentCount || memberCounts.totalMembers})</span>
                        </span>
                        <span>•</span>
                        <span>
                          {new Date(a.createdAt).toLocaleDateString('bn-BD', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed mb-4">
                      {a.content}
                    </p>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-[#262b34] text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-600 dark:text-slate-400">প্রকাশক:</span>
                        <span className="font-bold text-slate-900 dark:text-white">{a.authorName}</span>
                        {roleBadge(a.authorRole)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

          </div>
        )}

        {/* ================= TAB 3: MEMBERS DIRECTORY ================= */}
        {activeTab === 'members' && (
          <div className="space-y-6">
            
            {/* Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-2">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {canViewStudentMembers
                      ? `ক্লাসরুম মেম্বার তালিকা (${memberCounts.totalMembers} জন)`
                      : `কোর্স শিক্ষক ও নির্দেশকবৃন্দ (${members.teachers.length || memberCounts.teachersCount} জন)`}
                  </span>
                </h3>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200/60 dark:border-orange-800/60">
                  {members.teachers.length || memberCounts.teachersCount} জন শিক্ষক
                </span>
                {canViewStudentMembers && (
                  <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
                    {members.students.length || memberCounts.studentsCount} জন শিক্ষার্থী
                  </span>
                )}
                {canViewStudentMembers && (
                  <button
                    type="button"
                    onClick={() => { setShowEmailList(true); setEmailCopyNotice(''); }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-700 transition hover:bg-orange-100 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-300 dark:hover:bg-orange-900/60"
                  >
                    <Mail className="h-3.5 w-3.5" /> Get all email
                  </button>
                )}
              </div>
            </div>

            {showEmailList && canViewStudentMembers && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs px-4 py-6" role="dialog" aria-modal="true" aria-labelledby="batch-email-title">
                <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#262b34] dark:bg-[#111318] sm:p-6">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <h3 id="batch-email-title" className="text-base font-bold text-slate-900 dark:text-white">Batch member emails</h3>
                      <p className="mt-1 text-xs text-slate-500">{batchEmails.length}টি unique email</p>
                    </div>
                    <button type="button" onClick={() => setShowEmailList(false)} aria-label="Close email list" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#151921]"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#262b34] dark:bg-[#0b0d12]">
                    {batchEmails.length ? (
                      <pre className="whitespace-pre-wrap break-all font-mono text-sm leading-7 text-slate-700 dark:text-slate-200">{batchEmails.join('\n')}</pre>
                    ) : (
                      <p className="py-6 text-center text-sm text-slate-500">কোনো email পাওয়া যায়নি।</p>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                    {emailCopyNotice && <span role="status" className="mr-auto text-xs font-semibold text-emerald-600 dark:text-emerald-400">{emailCopyNotice}</span>}
                    <button type="button" onClick={() => void copyBatchEmails()} disabled={!batchEmails.length} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 px-4 py-2.5 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-50"><Clipboard className="h-4 w-4" /> Copy all email</button>
                    <button type="button" onClick={() => setShowEmailList(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#262b34] dark:text-slate-200 dark:hover:bg-[#151921]">Close</button>
                  </div>
                </div>
              </div>
            )}

            {/* Removal Notification */}
            {removeNotice && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{removeNotice}</span>
              </div>
            )}

            {loadingMembers ? (
              <div className="py-12 text-center text-slate-400 text-xs font-semibold">
                মেম্বার তালিকা লোড হচ্ছে...
              </div>
            ) : (
              <div className="space-y-6">
                
                {/* Teachers Section */}
                <div>
                  {canViewStudentMembers && (
                    <div className="mb-3 flex items-center gap-2">
                      <GraduationCap className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        শিক্ষক ও ইনস্ট্রাক্টর ({members.teachers.length} জন)
                      </h4>
                    </div>
                  )}

                  {members.teachers.length === 0 ? (
                    <div className="rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] p-8 text-center text-xs text-slate-400 font-medium">
                      বর্তমানে এই ক্লাসরুমে কোনো শিক্ষক নির্ধারিত নেই।
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {members.teachers.map((t: any) => (
                        <div
                          key={t._id}
                          className="group relative overflow-hidden p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111318] border border-orange-200 dark:border-orange-900/60 shadow-xs hover:shadow-lg hover:border-orange-400 transition-all flex items-center gap-3.5"
                        >
                          <UserAvatar
                            name={t.name}
                            avatarUrl={t.avatarUrl}
                            role="teacher"
                            size="lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate block">
                                {t.name}
                              </span>
                              {roleBadge('teacher')}
                            </div>
                            <span className="text-[11px] font-mono font-bold text-orange-600 dark:text-orange-400 block truncate">
                              {t.gravId ? `Grav ID: ${t.gravId}` : 'শিক্ষক'}
                            </span>
                            {t.email && (
                              <span className="text-[11px] text-slate-400 block truncate mt-0.5">
                                {t.email}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Students Section (Only visible to Admins and Teachers) */}
                {canViewStudentMembers && (
                  <div className="pt-2 border-t border-slate-200 dark:border-[#262b34]">
                    <div className="mb-3 flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        ভর্তিকৃত শিক্ষার্থী ({members.students.length} জন)
                      </h4>
                    </div>

                    {members.students.length === 0 ? (
                      <div className="rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] p-8 text-center text-xs text-slate-400 font-medium">
                        এই ব্যাচে এখনো কোনো শিক্ষার্থী নেই।
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {members.students.map((s) => (
                          <div
                            key={s._id}
                            className="group relative overflow-hidden p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111318] border border-slate-200/90 dark:border-[#262b34] shadow-xs hover:shadow-lg hover:border-emerald-300 transition-all flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                              <UserAvatar
                                name={s.name}
                                avatarUrl={s.avatarUrl}
                                role="student"
                                size="lg"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 mb-0.5">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate block">
                                    {s.name}
                                  </span>
                                  {roleBadge('student')}
                                </div>
                                <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 block truncate">
                                  {s.gravId ? `Grav ID: ${s.gravId}` : 'শিক্ষার্থী'}
                                </span>
                              </div>
                            </div>

                            {/* Admin Actions: Shift Batch & Remove Student */}
                            {isAdmin && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenShiftModal(s)}
                                  title="ব্যাচ বা কোর্স পরিবর্তন করুন (শিফট)"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/50 border border-orange-200/80 dark:border-orange-800/60 text-xs font-bold transition-all cursor-pointer shadow-2xs"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5" />
                                  <span>শিফট</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setStudentToRemove(s)}
                                  title="এই ব্যাচ/কোর্স থেকে রিমুভ করুন"
                                  className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-200 dark:hover:border-rose-900/50 transition-all shrink-0 cursor-pointer"
                                >
                                  <UserMinus className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              </div>
            )}

          </div>
        )}

        {/* ================= TAB 4: ATTENDANCE ================= */}
        {activeTab === 'attendance' && (
          <ClassroomAttendanceTab
            batchId={batchId}
            user={user}
            assignedTeachers={batch?.assignedTeachers}
          />
        )}

      </div>

      {/* ================= MODAL: REMOVE STUDENT CONFIRMATION ================= */}
      {studentToRemove && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-[#111318] rounded-3xl p-6 border border-slate-200 dark:border-[#262b34] shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  কোর্স/ব্যাচ থেকে রিমুভ করবেন?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ভুলবশত ভর্তি বাতিলকরণ
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#151921] border border-slate-100 dark:border-[#262b34] mb-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">শিক্ষার্থী:</span>
                <span className="font-bold text-slate-900 dark:text-white">{studentToRemove.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Grav ID:</span>
                <span className="font-mono font-bold text-orange-600 dark:text-orange-400">{studentToRemove.gravId || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">বর্তমান ব্যাচ:</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">{batch?.name}</span>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 mb-6 leading-relaxed">
              আপনি কি নিশ্চিত যে এই শিক্ষার্থীকে এই ব্যাচ থেকে বাতিল করতে চান? শিক্ষার্থী আর এই ক্লাসরুম, লেকচার ও এক্সামে প্রবেশ করতে পারবে না, তার এই ব্যাচের ট্রানজ্যাকশনগুলো মুছে যাবে এবং ফাইন্যান্স হালনাগাদ হবে।
            </p>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={removingStudent}
                onClick={() => setStudentToRemove(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#262b34] text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#151921] transition-colors"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={removingStudent}
                onClick={handleConfirmRemoveStudent}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 active:scale-95 transition-all disabled:opacity-50"
              >
                {removingStudent ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>রিমুভ হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>হ্যাঁ, রিমুভ করুন</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: SHIFT STUDENT BATCH ================= */}
      {studentToShift && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-[#111318] rounded-3xl p-6 sm:p-7 border border-slate-200 dark:border-[#262b34] shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-2xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                <ArrowRightLeft className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  শিক্ষার্থীর ব্যাচ / কোর্স শিফট করুন
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  একই কোর্স বা অন্য কোনো কোর্সের ভিন্ন ব্যাচে স্থানান্তর
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#151921] border border-slate-100 dark:border-[#262b34] mb-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">শিক্ষার্থী:</span>
                <span className="font-bold text-slate-900 dark:text-white">{studentToShift.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Grav ID:</span>
                <span className="font-mono font-bold text-orange-600 dark:text-orange-400">{studentToShift.gravId || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">বর্তমান ব্যাচ:</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">{batch?.name} ({batch?.courseId?.title})</span>
              </div>
            </div>

            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  নতুন ব্যাচ নির্বাচন করুন <span className="text-rose-500">*</span>
                </label>
                {loadingBatchesForShift ? (
                  <div className="py-4 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-orange-500" />
                    <span>ব্যাচ তালিকা লোড হচ্ছে...</span>
                  </div>
                ) : (
                  <select
                    value={selectedTargetBatchId}
                    onChange={(e) => setSelectedTargetBatchId(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#262b34] bg-slate-50 dark:bg-[#151921] text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    <option value="">-- ব্যাচ নির্বাচন করুন --</option>
                    {allBatchesForShift
                      .filter((b) => b._id !== batchId)
                      .map((b) => {
                        const cTitle = b.courseId?.title || 'কোর্স';
                        const fee = b.courseId?.discountPrice ?? b.courseId?.courseFee ?? b.courseId?.regularPrice ?? b.fee ?? 0;
                        return (
                          <option key={b._id} value={b._id}>
                            {b.name} — {cTitle} (ফি: ৳{fee.toLocaleString('bn-BD')})
                          </option>
                        );
                      })}
                  </select>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  * নতুন ব্যাচে শিফট করার সাথে সাথে ওই কোর্সের বর্তমান ফি ব্যাচ-ফি হিসেবে সেট হবে এবং পূর্বের পরিশোধিত কিস্তির হিসাব অক্ষুণ্ণ রেখে নতুন বকেয়া স্বয়ংক্রিয়ভাবে হিসাব হবে।
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={shiftingStudent}
                onClick={() => setStudentToShift(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#262b34] text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#151921] transition-colors"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={shiftingStudent || !selectedTargetBatchId}
                onClick={handleConfirmShiftStudent}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 text-white text-xs font-bold shadow-md shadow-orange-950/25 active:scale-95 transition-all disabled:opacity-50"
              >
                {shiftingStudent ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>শিফট হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>ব্যাচ শিফট করুন</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* ================= MODAL: CREATE ANNOUNCEMENT ================= */}
      {showAnnounceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#111318] rounded-3xl p-6 sm:p-7 border border-slate-200 dark:border-[#262b34] shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-[#262b34] mb-5">
              <div className="flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-orange-600" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">নতুন এনাউন্সমেন্ট তৈরি করুন</h3>
              </div>
              <button
                onClick={() => setShowAnnounceModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateAnnouncement} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  ঘোষণার বিষয় / শিরোনাম *
                </label>
                <input
                  type="text"
                  required
                  value={announceForm.title}
                  onChange={(e) => setAnnounceForm({ ...announceForm, title: e.target.value })}
                  placeholder="যেমন: আগামী রবিবারের স্পেশাল ক্লাস ও সিলেবাস"
                  className="w-full bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] rounded-xl px-4 py-2.5 text-xs font-medium text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  বিস্তারিত বার্তা *
                </label>
                <textarea
                  required
                  rows={5}
                  value={announceForm.content}
                  onChange={(e) => setAnnounceForm({ ...announceForm, content: e.target.value })}
                  placeholder="আপনার নোটিশ বিস্তারিত এখানে লিখুন..."
                  className="w-full bg-slate-50 dark:bg-[#151921] border border-slate-200 dark:border-[#262b34] rounded-xl p-3.5 text-xs font-medium text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-orange-500 leading-relaxed"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="pinCheck"
                  checked={announceForm.isPinned}
                  onChange={(e) => setAnnounceForm({ ...announceForm, isPinned: e.target.checked })}
                  className="w-4 h-4 rounded text-orange-600 focus:ring-orange-500"
                />
                <label htmlFor="pinCheck" className="text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  গুরুত্বপূর্ণ নোটিশ হিসেবে উপরে পিন করে রাখুন
                </label>
              </div>

              <div className="p-3.5 rounded-2xl bg-orange-50 dark:bg-orange-950/50 border border-orange-200/70 dark:border-orange-800/60 text-orange-800 dark:text-orange-300 text-[11px] leading-relaxed flex items-center gap-2">
                <Mail className="w-4 h-4 text-orange-600 shrink-0" />
                <span>এই নোটিশটি পাবলিশ হওয়া মাত্রই ক্লাসের সকল এনরোল্ড সদস্যের ইমেইলে পাঠিয়ে দেওয়া হবে।</span>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#262b34]">
                <button
                  type="button"
                  onClick={() => setShowAnnounceModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 dark:text-slate-400 transition-colors"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submittingAnnounce}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-orange-700 hover:from-orange-700 hover:to-orange-800 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-all"
                >
                  {submittingAnnounce ? 'প্রকাশ করা হচ্ছে...' : 'পাবলিশ ও ইমেইল পাঠান'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Native LiveKit WebRTC Classroom Modal */}
      {batch && (
        <LiveKitClassroomModal
          isOpen={isJitsiOpen}
          onClose={() => setIsJitsiOpen(false)}
          roomName={`Batch-${batchId}`}
          displayName={user?.name || 'শিক্ষার্থী'}
          email={user?.email || ''}
          subjectTitle={`${batch.name} — লাইভ ক্লাস`}
        />
      )}

    </div>
  );
}
