<script setup lang="ts">import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue';
import { useErrorToast } from '@/composables/useErrorToast';
import { ChevronLeft, RefreshCw, Search, Trophy, Play, Send, X } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import UserChip from '@/components/UserChip.vue';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import Pagination from '@/components/Pagination.vue';
import { fetchContestDetail, fetchContestList } from '@/services/api';
import { useNavigation } from '@/stores/navigation';
import { usePanel } from '@/stores/panel';
import type { ContestDetail, ContestProblemSummary, ContestSummary } from '@/shared/types';
const ContestReplay = defineAsyncComponent(() => import('@/components/ContestReplay.vue'));
const navigation = useNavigation();
const panel = usePanel();
const webBuild = import.meta.env.VITE_WEB_BUILD === 'true';
const PAGE_SIZE = 30;
const contests = ref<ContestSummary[]>([]);
const allContests = ref<ContestSummary[]>([]);
const page = ref(1);
const filteredPage = ref(1);
const totalPages = ref(1);
const total = ref(0);
const query = ref('');
const loading = ref(false);
const loadingAll = ref(false);
const allLoaded = ref(false);
const refreshing = ref(false);
const error = ref<string | null>(null);
useErrorToast(error);
const detail = ref<ContestDetail | null>(null);
const detailLoading = ref(false);
const replayOpen = ref(false);
const replayAvailable = computed(() => detail.value?.contest.replay === true || detail.value?.contest.replay === 'Y');
const isSearching = computed(() => query.value.trim().length > 0);
const filteredContests = computed(() => {
    const value = query.value.trim().toLowerCase();
    if (!value)
        return [];
    return allContests.value.filter((contest) =>
        String(contest.contestId).includes(value) ||
        contest.title.toLowerCase().includes(value));
});
const filteredTotalPages = computed(() => Math.max(1, Math.ceil(filteredContests.value.length / PAGE_SIZE)));
const visibleContests = computed(() => {
    if (!isSearching.value)
        return contests.value;
    const start = (filteredPage.value - 1) * PAGE_SIZE;
    return filteredContests.value.slice(start, start + PAGE_SIZE);
});
let token = 0;
let detailRequest = 0;
function statusOf(contest: ContestSummary): {
    label: string;
    tone: 'running' | 'upcoming' | 'ended';
} {
    const now = Date.now();
    const parse = (value: string | null) => {
        if (!value)
            return Number.NaN;
        return new Date(value.replace(' ', 'T')).getTime();
    };
    const start = parse(contest.startTime);
    const end = parse(contest.endTime);
    if (Number.isFinite(start) && now < start)
        return { label: '未开始', tone: 'upcoming' };
    if (Number.isFinite(end) && now > end)
        return { label: '已结束', tone: 'ended' };
    return { label: '进行中', tone: 'running' };
}
async function load(target = page.value): Promise<void> {
    const current = ++token;
    error.value = null;
    loading.value = contests.value.length === 0;
    refreshing.value = true;
    try {
        const first = await fetchContestList(target, true);
        if (current !== token)
            return;
        apply(first.value);
        page.value = target;
        if (first.fromCache) {
            const fresh = await fetchContestList(target, false);
            if (current !== token)
                return;
            apply(fresh.value);
        }
    }
    catch (caught) {
        if (current !== token)
            return;
        error.value = caught instanceof Error ? caught.message : String(caught);
    }
    finally {
        if (current === token) {
            loading.value = false;
            refreshing.value = false;
        }
    }
}
function apply(value: {
    list: ContestSummary[];
    totalPages: number;
    total: number;
}): void {
    contests.value = value.list;
    totalPages.value = value.totalPages;
    total.value = value.total;
}
async function ensureAllContests(): Promise<void> {
    if (allLoaded.value || loadingAll.value)
        return;
    loadingAll.value = true;
    const collected: ContestSummary[] = [];
    try {
        const first = await fetchContestList(1, true);
        collected.push(...first.value.list);
        const pages = Math.max(1, first.value.totalPages);
        for (let current = 2; current <= pages; current += 1) {
            const result = await fetchContestList(current, true);
            collected.push(...result.value.list);
        }
        allContests.value = collected;
        allLoaded.value = true;
    }
    catch (caught) {
        error.value = caught instanceof Error ? caught.message : String(caught);
    }
    finally {
        loadingAll.value = false;
    }
}
function applySearch(): void {
    query.value = query.value.trim();
    filteredPage.value = 1;
    if (query.value)
        void ensureAllContests();
}
function clearSearch(): void {
    query.value = '';
    filteredPage.value = 1;
    void load(1);
}
async function openContest(contest: ContestSummary | number): Promise<void> {
    const contestId = typeof contest === 'number' ? contest : contest.contestId;
    if (typeof contest !== 'number') {
        navigation.viewContest(contestId);
        return;
    }
    const current = ++detailRequest;
    detail.value = null;
    detailLoading.value = true;
    error.value = null;
    try {
        const first = await fetchContestDetail(contestId, true);
        if (current !== detailRequest) return;
        detail.value = first.value;
        if (first.fromCache) {
            const fresh = await fetchContestDetail(contestId, false);
            if (current !== detailRequest) return;
            detail.value = fresh.value;
        }
    }
    catch (caught) {
        if (current !== detailRequest) return;
        error.value = caught instanceof Error ? caught.message : String(caught);
    }
    finally {
        if (current === detailRequest) detailLoading.value = false;
    }
}
function closeContest(): void {
    replayOpen.value = false;
    detail.value = null;
    navigation.navigate('contests');
}
function openProblem(problemId: number | null): void {
    if (problemId !== null && detail.value)
        navigation.viewContestProblem(detail.value.contest.contestId, problemId);
}
function submitProblem(problem: ContestProblemSummary): void {
    const current = detail.value;
    if (!current || problem.problemId === null)
        return;
    const index = current.problems.indexOf(problem);
    if (index < 0)
        return;
    navigation.submitProblem(problem.problemId, {
        contestId: current.contest.contestId,
        contestPid: index,
    });
}
function problemStatusClass(status: string | null | undefined): string {
    const value = String(status ?? '').toUpperCase();
    if (value === 'AC' || value === 'ACCEPTED') {
        return 'border-emerald-500/40 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300';
    }
    if (value.includes('WAIT') || value.includes('PENDING') || value.includes('JUDG')) {
        return 'border-amber-500/40 bg-amber-500/20 text-amber-700 dark:text-amber-300';
    }
    if (/^(SUBMIT|WA|TLE|MLE|RE|CE|OLE|PE|FAIL)/.test(value)) {
        return 'border-rose-500/40 bg-rose-500/20 text-rose-700 dark:text-rose-300';
    }
    return 'border-input';
}
function problemStatusLabel(status: string | null | undefined): string {
    const value = String(status ?? '').toUpperCase();
    if (value === 'AC' || value === 'ACCEPTED')
        return '已通过';
    if (value === 'SUBMIT')
        return '未通过';
    if (value)
        return value;
    return '未作答';
}
const detailStatus = computed(() => (detail.value ? statusOf(detail.value.contest) : null));
watch(query, (value) => {
    filteredPage.value = 1;
    if (value.trim())
        void ensureAllContests();
});
watch(() => navigation.activeContestId.value, (contestId) => {
    if (navigation.currentView.value !== 'contests') return;
    if (contestId > 0) void openContest(contestId);
    else {
        detailRequest += 1;
        detailLoading.value = false;
        detail.value = null;
        void load(contests.value.length === 0 ? 1 : page.value);
    }
});
onMounted(() => {
    if (navigation.activeContestId.value > 0) {
        void openContest(navigation.activeContestId.value).catch(() => undefined);
    } else {
        void load(1).catch(() => undefined);
    }
});
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-6 p-6" :aria-busy="refreshing || detailLoading">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight">竞赛&作业</h1>
        <p class="text-sm text-muted-foreground">
          <template v-if="detail">{{ detail.contest.title }}</template>
          <template v-else>共 {{ total }} 场比赛</template>
        </p>
      </div>
      <div class="flex items-center gap-2">
        <Button v-if="detail" variant="outline" size="sm" @click="closeContest">
          <ChevronLeft />
          返回列表
        </Button>
        <Button
          v-else
          variant="outline"
          size="icon"
          :disabled="refreshing"
          title="刷新"
          @click="load(page)"
        >
          <RefreshCw :class="refreshing ? 'animate-spin' : ''" />
        </Button>
        <Button
          v-if="detail && replayAvailable && !webBuild"
          variant="outline"
          size="sm"
          :disabled="detailLoading"
          @click="panel.close(); replayOpen = true"
        >
          <Play />
          回放
        </Button>
        <Button
          v-if="detail"
          variant="outline"
          size="sm"
          @click="panel.openRank(detail.contest.contestId, detail.contest.title, true)"
        >
          <Trophy />
          OI 排名
        </Button>
        <Button
          v-if="detail"
          variant="outline"
          size="sm"
          @click="panel.openRank(detail.contest.contestId, detail.contest.title, false)"
        >
          <Trophy />
          订正排名
        </Button>
      </div>
    </div>

    <template v-if="!detail">
      <form class="flex items-center gap-2" @submit.prevent="applySearch">
        <div class="relative flex-1">
          <Search
            class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            v-model="query"
            class="pl-9"
            placeholder="按编号或标题搜索竞赛或作业"
            :disabled="loading"
          />
        </div>
        <Button type="submit" :disabled="loading || loadingAll">搜索</Button>
        <Button
          v-if="query"
          type="button"
          variant="ghost"
          :disabled="loading"
          @click="clearSearch"
        >
          <X />
          清除
        </Button>
      </form>

      <div v-if="isSearching" class="flex items-center gap-2 text-xs text-muted-foreground">
        <template v-if="loadingAll">
          <RefreshCw class="size-3.5 animate-spin" />
          <span>正在载入全部竞赛…</span>
        </template>
        <template v-else>
          <span>共 {{ allContests.length }} 场 · 每页 {{ PAGE_SIZE }} 场</span>
          <span>· 匹配 {{ filteredContests.length }} 场</span>
        </template>
      </div>

      <div v-if="loading && !isSearching && contests.length === 0" class="space-y-2">
        <Skeleton v-for="index in 6" :key="index" class="h-16 w-full rounded-lg" />
      </div>

      <div v-else-if="loadingAll && !filteredContests.length" class="space-y-2">
        <Skeleton v-for="index in 6" :key="index" class="h-16 w-full rounded-lg" />
      </div>

      <div v-else-if="visibleContests.length" class="divide-y rounded-xl border">
        <button
          v-for="contest in visibleContests"
          :key="contest.contestId"
          class="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-accent/50"
          @click="openContest(contest)"
        >
          <Trophy class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-2">
              <span class="truncate font-medium">{{ contest.title }}</span>
              <Badge
                :variant="statusOf(contest).tone === 'running' ? 'default' : 'secondary'"
                :class="
                  statusOf(contest).tone === 'running'
                    ? 'bg-emerald-600 text-white'
                    : statusOf(contest).tone === 'upcoming'
                      ? 'bg-amber-500 text-white'
                      : ''
                "
              >
                {{ statusOf(contest).label }}
              </Badge>
            </span>
            <span class="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <span>#{{ contest.contestId }}</span>
              <span>{{ contest.startTime ?? '—' }}</span>
              <span>→ {{ contest.endTime ?? '—' }}</span>
              <span v-if="contest.creator">创建者 {{ contest.creator }}</span>
            </span>
          </span>
        </button>
      </div>

      <div
        v-else
        class="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground"
      >
        <template v-if="isSearching">没有匹配「{{ query.trim() }}」的竞赛或作业</template>
        <template v-else>没有比赛</template>
      </div>

      <Pagination
        v-if="isSearching && filteredContests.length"
        v-model:page="filteredPage"
        :total-pages="filteredTotalPages"
        :disabled="loadingAll"
      />
      <Pagination
        v-else-if="!isSearching && totalPages > 1"
        :page="page"
        :total-pages="totalPages"
        :disabled="refreshing"
        @update:page="load"
      />
    </template>

    <template v-else>
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <Badge v-if="detailStatus" :variant="detailStatus.tone === 'running' ? 'default' : 'secondary'">
          {{ detailStatus.label }}
        </Badge>
        <span class="rounded-md border px-2 py-1 text-xs">
          {{ detail.contest.startTime ?? '—' }} → {{ detail.contest.endTime ?? '—' }}
        </span>
      </div>

      <div v-if="detailLoading" class="space-y-2">
        <Skeleton v-for="index in 5" :key="index" class="h-11 w-full rounded-lg" />
      </div>

      <div v-else-if="detail.problems.length" class="divide-y rounded-xl border">
        <div
          v-for="problem in detail.problems"
          :key="problem.num"
          class="flex w-full items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/50"
        >
          <button class="flex min-w-0 flex-1 items-center gap-3 text-left" @click="openProblem(problem.problemId)">
            <span
              class="flex size-7 shrink-0 items-center justify-center rounded-md border font-mono text-xs"
              :class="problemStatusClass(problem.status)"
              :title="problemStatusLabel(problem.status)"
            >
              {{ problem.num }}
            </span>
            <span class="min-w-0 flex-1 truncate text-sm">{{ problem.title }}</span>
            <span v-if="problem.problemId" class="shrink-0 font-mono text-xs text-muted-foreground">
              #{{ problem.problemId }}
            </span>
          </button>
          <Button
            v-if="problem.problemId"
            variant="outline"
            size="sm"
            class="shrink-0"
            @click="submitProblem(problem)"
          >
            <Send />
            提交
          </Button>
        </div>
      </div>

      <div
        v-else
        class="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground"
      >
        该比赛没有可见题目（可能尚未开始或为私有比赛）
      </div>

      <p v-if="detail.contest.creator" class="flex items-center gap-2 text-xs text-muted-foreground">
        创建者 <UserChip :username="detail.contest.creator" :size="20" />
      </p>
    </template>
    <ContestReplay v-if="replayOpen && detail" :contest-id="detail.contest.contestId" :title="detail.contest.title" @close="replayOpen = false" />
  </div>
</template>
