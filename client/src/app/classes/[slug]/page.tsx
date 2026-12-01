'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowRight, BookOpen, ChevronRight, Compass, Search, X } from 'lucide-react';
import { api } from '@/lib/api';
import {
  getSharedAcademicClasses,
  AcademicClassItem,
  getClassSlug,
  normalizeClassLabel,
} from '@/lib/classes';
import { CourseCard } from '@/components/course/CourseCard';

export default function DedicatedClassPage() {
  const params = useParams();
  const slugParam = (params?.slug as string) || '';
  const [academicClass, setAcademicClass] = useState<AcademicClassItem | null>(null);
  const [allClasses, setAllClasses] = useState<AcademicClassItem[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchClassData();
  }, [slugParam]);

  const fetchClassData = async () => {
    setLoading(true);
    setSearchQuery('');
    try {
      const classList = await getSharedAcademicClasses();
      setAllClasses(classList);

      const matchedLocal = classList.find(
        (item) =>
          getClassSlug(item).toLowerCase() === slugParam.toLowerCase() ||
          item.name.toLowerCase() === slugParam.replace(/-/g, ' ').toLowerCase() ||
          item._id === slugParam,
      );

      let backendData: any = null;
      try {
        const response = await api.get(`/classes/${slugParam}`);
        if (response.data?.success && response.data.data) backendData = response.data.data;
      } catch {
        // Fall back to the shared class list when the class endpoint is unavailable.
      }

      if (backendData?.academicClass) {
        setAcademicClass(backendData.academicClass);
        setCourses(backendData.courses || []);
      } else if (matchedLocal) {
        setAcademicClass(matchedLocal);
        try {
          const coursesResponse = await api.get('/courses', {
            params: { gradeLevel: matchedLocal.name, isPublished: true },
          });
          if (coursesResponse.data?.success) setCourses(coursesResponse.data.data || []);
        } catch (error) {
          console.warn('Courses fetch error:', error);
        }
      } else {
        setAcademicClass({
          _id: 'default',
          name: slugParam.replace(/-/g, ' '),
          order: 1,
          description: 'এই শ্রেণির জন্য একাডেমিক কোর্স ও ব্যাচগুলো দেখুন।',
        });
        setCourses([]);
      }
    } catch (error) {
      console.error('Failed to load class page data:', error);
    } finally {
      setLoading(false);
    }
  };

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter((course) =>
      [course.title, course.subject, course.description]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q)),
    );
  }, [courses, searchQuery]);

  const className = academicClass?.name || 'Class';
  const shortLabel = className.replace(/\s+academic\s+program\s*$/i, '').trim() || className;
  const hasProgramSuffix = /\bacademic\s+program\b/i.test(className);
  const subtitleText =
    academicClass?.subtitle ||
    academicClass?.description ||
    'শ্রেণিভিত্তিক সেরা শিক্ষক ও লাইভ মেন্টরশিপের মাধ্যমে পরিকল্পিত পূর্ণাঙ্গ একাডেমিক প্রস্তুতি।';

  return (
    <main className="ga-page ga-public-page ga-modern-page bg-slate-50 text-slate-950 dark:bg-[#090b10] dark:text-slate-100 pb-20">
      <header className="border-b border-slate-200 bg-white dark:border-white/10 dark:bg-[#0d1016]">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-11 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Link href="/" className="transition-colors hover:text-orange-600 dark:hover:text-orange-400">
              হোম
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            <Link href="/courses" className="transition-colors hover:text-orange-600 dark:hover:text-orange-400">
              সকল কোর্স
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-bold text-slate-800 dark:text-slate-200">{shortLabel}</span>
          </nav>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-end">
            <div>
              <h1 className="max-w-3xl text-3xl font-black leading-tight tracking-[-0.03em] text-slate-950 dark:text-white sm:text-4xl">
                {hasProgramSuffix ? (
                  <>
                    {shortLabel}{' '}
                    <span className="text-orange-600 dark:text-orange-400">Academic Program</span>
                  </>
                ) : (
                  shortLabel
                )}
              </h1>
              <p className="mt-2.5 max-w-2xl text-sm font-medium leading-7 text-slate-600 dark:text-slate-400 sm:text-base">
                {subtitleText}
              </p>
            </div>

            <label className="group relative block">
              <span className="sr-only">এই শ্রেণির কোর্স খুঁজুন</span>
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-orange-600" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={`${shortLabel}-এর কোর্স খুঁজুন`}
                className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-10 text-sm font-medium text-slate-900 outline-none transition focus:border-orange-500 focus:ring-4 focus:ring-orange-500/10 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:placeholder:text-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="সার্চ মুছুন"
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </label>
          </div>

          {allClasses.length > 1 && (
            <div className="mt-6 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {allClasses.map((item) => {
                const slug = getClassSlug(item);
                const isActive =
                  slug.toLowerCase() === slugParam.toLowerCase() ||
                  normalizeClassLabel(item.name) === normalizeClassLabel(className);
                const pillLabel = item.name.replace(/\s+academic\s+program\s*$/i, '').trim();
                return (
                  <Link
                    key={item._id || slug}
                    href={`/classes/${slug}`}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      isActive
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-orange-300 hover:text-orange-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-orange-500/40 dark:hover:text-orange-400'
                    }`}
                  >
                    {pillLabel}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </header>

      <section id="courses-section" className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 sm:pt-10 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <BookOpen className="h-4 w-4 text-orange-600 dark:text-orange-400" />
            <span>{loading ? 'লোড হচ্ছে...' : `${filteredCourses.length}টি কোর্স পাওয়া গেছে`}</span>
          </div>
          <Link
            href="/courses"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 transition-colors hover:text-orange-700 dark:text-orange-400 dark:hover:text-orange-300"
          >
            সব শ্রেণির কোর্স <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-80 rounded-2xl border border-slate-200 bg-white animate-pulse dark:border-white/10 dark:bg-[#111318]"
              />
            ))}
          </div>
        ) : filteredCourses.length === 0 ? (
          <div className="ga-card px-6 py-14 text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-orange-600 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-400">
              <Compass className="h-5 w-5" />
            </span>
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              {searchQuery.trim() ? 'সার্চের সাথে মিলিয়ে কোনো কোর্স পাওয়া যায়নি' : 'এই শ্রেণির কোনো কোর্স এখনো নেই'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {searchQuery.trim() ? 'অন্য কীওয়ার্ড দিয়ে চেষ্টা করুন অথবা সার্চ মুছুন।' : 'নতুন কোর্স প্রকাশ হলে এখানে দেখা যাবে।'}
            </p>
            {searchQuery.trim() ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="ga-primary-button mt-5 text-xs"
              >
                সার্চ মুছুন
              </button>
            ) : (
              <Link href="/courses" className="ga-primary-button mt-5 text-xs">
                সব কোর্স দেখুন <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {filteredCourses.map((course) => (
              <CourseCard key={course._id} course={{ ...course, gradeLevel: course.gradeLevel || className }} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
