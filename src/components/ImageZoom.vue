<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, Download, Minus, Plus, RotateCcw, X } from '@lucide/vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToasts } from '@/stores/toasts';

interface ViewerImage {
    src: string;
    alt: string;
}

const ZOOM_STEP = 0.1;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
const SWIPE_THRESHOLD = 50;
const DRAG_THRESHOLD = 4;

const toasts = useToasts();
const webBuild = import.meta.env.VITE_WEB_BUILD === 'true';
const open = ref(false);
const images = ref<ViewerImage[]>([]);
const index = ref(0);
const zoom = ref(1);
const panX = ref(0);
const panY = ref(0);
const dragging = ref(false);
const saving = ref(false);
const contentRef = ref<HTMLDivElement | null>(null);

let previousOverflow = '';
let dragStartX = 0;
let dragStartY = 0;
let dragStartPanX = 0;
let dragStartPanY = 0;
let dragMoved = false;
let touchMode: 'none' | 'pan' | 'swipe' = 'none';
let touchStartX = 0;
let touchStartY = 0;
let touchStartPanX = 0;
let touchStartPanY = 0;

const current = computed(() => images.value[index.value] ?? null);
const hasMultiple = computed(() => images.value.length > 1);
const zoomLabel = computed(() => `${Math.round(zoom.value * 100)}%`);
const imageStyle = computed(() => ({
    transform: `translate(${panX.value}px, ${panY.value}px) scale(${zoom.value})`,
    transition: dragging.value ? 'none' : 'transform 0.2s ease',
}));
const cursorClass = computed(() => (zoom.value > 1
    ? (dragging.value ? 'cursor-grabbing' : 'cursor-grab')
    : ''));

function resetView(): void {
    zoom.value = 1;
    panX.value = 0;
    panY.value = 0;
    dragMoved = false;
}
function applyZoom(next: number): void {
    zoom.value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(next * 10) / 10));
    if (zoom.value <= 1) {
        panX.value = 0;
        panY.value = 0;
    }
}
function zoomIn(): void {
    applyZoom(zoom.value + ZOOM_STEP);
}
function zoomOut(): void {
    applyZoom(zoom.value - ZOOM_STEP);
}
function showImage(next: number): void {
    if (next < 0 || next >= images.value.length)
        return;
    index.value = next;
    resetView();
}
function imageSource(image: HTMLImageElement): string {
    return image.currentSrc || image.src;
}
function isPreviewable(image: HTMLImageElement): boolean {
    const src = imageSource(image);
    if (!src || /gravatar|cravatar/i.test(src))
        return false;
    return !image.closest('.xmoj-no-zoom');
}
function collectImages(): HTMLImageElement[] {
    return [...document.querySelectorAll<HTMLImageElement>('.announcement-body img')]
        .filter(isPreviewable);
}
function openViewer(target: HTMLImageElement): void {
    const elements = collectImages();
    const entries = elements.map((image) => ({
        element: image,
        src: imageSource(image),
        alt: image.alt || image.title || '',
    }));
    images.value = entries.map((entry) => ({ src: entry.src, alt: entry.alt }));
    if (images.value.length === 0) {
        images.value = [{ src: imageSource(target), alt: target.alt || target.title || '' }];
        index.value = 0;
    }
    else {
        const clicked = entries.findIndex((entry) => entry.element === target);
        index.value = clicked >= 0 ? clicked : 0;
    }
    resetView();
    open.value = true;
}
function closeViewer(): void {
    open.value = false;
    images.value = [];
    index.value = 0;
    saving.value = false;
    resetView();
}
function onDocumentClick(event: MouseEvent): void {
    if (open.value)
        return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement))
        return;
    if (!target.closest('.announcement-body'))
        return;
    if (!isPreviewable(target))
        return;
    event.preventDefault();
    event.stopPropagation();
    openViewer(target);
}
function onKeydown(event: KeyboardEvent): void {
    if (!open.value)
        return;
    if (event.key === 'Escape') {
        event.preventDefault();
        closeViewer();
        return;
    }
    if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomIn();
        return;
    }
    if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomOut();
        return;
    }
    if (event.key === 'ArrowLeft') {
        event.preventDefault();
        showImage(index.value - 1);
        return;
    }
    if (event.key === 'ArrowRight') {
        event.preventDefault();
        showImage(index.value + 1);
    }
}
function onWheel(event: WheelEvent): void {
    event.preventDefault();
    applyZoom(zoom.value + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP));
}
function onMouseDown(event: MouseEvent): void {
    if (zoom.value <= 1 || event.button !== 0)
        return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button'))
        return;
    dragging.value = true;
    dragMoved = false;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragStartPanX = panX.value;
    dragStartPanY = panY.value;
    event.preventDefault();
}
function onMouseMove(event: MouseEvent): void {
    if (!dragging.value)
        return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    if (Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD)
        dragMoved = true;
    panX.value = dragStartPanX + dx;
    panY.value = dragStartPanY + dy;
}
function onMouseUp(): void {
    dragging.value = false;
}
function onContentClick(event: MouseEvent): void {
    if (dragMoved) {
        dragMoved = false;
        return;
    }
    if (event.target !== contentRef.value)
        return;
    closeViewer();
}
function onTouchStart(event: TouchEvent): void {
    if (event.touches.length !== 1)
        return;
    const touch = event.touches[0];
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchStartPanX = panX.value;
    touchStartPanY = panY.value;
    touchMode = zoom.value > 1 ? 'pan' : 'swipe';
}
function onTouchMove(event: TouchEvent): void {
    if (touchMode !== 'pan' || event.touches.length !== 1)
        return;
    const touch = event.touches[0];
    panX.value = touchStartPanX + (touch.clientX - touchStartX);
    panY.value = touchStartPanY + (touch.clientY - touchStartY);
    event.preventDefault();
}
function onTouchEnd(event: TouchEvent): void {
    if (touchMode === 'swipe') {
        const touch = event.changedTouches[0];
        if (touch) {
            const dx = touch.clientX - touchStartX;
            const dy = touch.clientY - touchStartY;
            if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy))
                showImage(index.value + (dx < 0 ? 1 : -1));
        }
    }
    touchMode = 'none';
}
function downloadDataUrl(src: string): void {
    const mime = src.match(/^data:([^;,]+)/)?.[1] ?? '';
    const extension = mime.includes('jpeg') ? 'jpg'
        : mime.includes('png') ? 'png'
            : mime.includes('gif') ? 'gif'
                : mime.includes('webp') ? 'webp'
                    : mime.includes('svg') ? 'svg'
                        : 'png';
    const link = document.createElement('a');
    link.href = src;
    link.download = `image.${extension}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}
async function saveCurrent(): Promise<void> {
    const image = current.value;
    if (!image || saving.value)
        return;
    saving.value = true;
    try {
        if (image.src.startsWith('data:')) {
            downloadDataUrl(image.src);
            toasts.success('图片已保存');
            return;
        }
        const result = await window.xmoj.app.saveImage(image.src);
        if (result.saved)
            toasts.success('图片已保存');
        else if (!result.canceled)
            toasts.error('图片保存失败');
    }
    catch (error) {
        toasts.error(error instanceof Error ? error.message : String(error));
    }
    finally {
        saving.value = false;
    }
}
watch(open, (value) => {
    if (typeof document === 'undefined')
        return;
    if (value) {
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
    }
    else {
        document.body.style.overflow = previousOverflow;
    }
});
onMounted(() => {
    window.addEventListener('click', onDocumentClick, true);
    window.addEventListener('keydown', onKeydown, true);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
});
onBeforeUnmount(() => {
    window.removeEventListener('click', onDocumentClick, true);
    window.removeEventListener('keydown', onKeydown, true);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    if (typeof document !== 'undefined')
        document.body.style.overflow = previousOverflow;
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && current"
      class="fixed inset-0 z-[70] flex flex-col bg-black/90 text-white backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
    >
      <header class="flex items-center justify-between gap-3 px-3 py-2">
        <div class="flex min-w-0 items-center gap-2">
          <Badge variant="secondary" class="border-transparent bg-white/15 text-white">
            {{ zoomLabel }}
          </Badge>
          <span v-if="hasMultiple" class="font-mono text-xs text-white/60">
            {{ index + 1 }} / {{ images.length }}
          </span>
        </div>
        <div class="flex items-center gap-1">
          <Button
            v-if="!webBuild"
            type="button"
            variant="ghost"
            size="icon-sm"
            class="text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15 dark:hover:text-white"
            title="保存图片"
            aria-label="保存图片"
            :disabled="saving"
            @click="saveCurrent"
          >
            <Download />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            class="text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15 dark:hover:text-white"
            title="关闭（Esc）"
            aria-label="关闭图片预览"
            @click="closeViewer"
          >
            <X />
          </Button>
        </div>
      </header>

      <div
        ref="contentRef"
        class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2"
        :class="cursorClass"
        @wheel.prevent="onWheel"
        @mousedown="onMouseDown"
        @touchstart.passive="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @click="onContentClick"
      >
        <img
          :src="current.src"
          :alt="current.alt"
          class="max-h-full max-w-full select-none object-contain"
          :style="imageStyle"
          draggable="false"
          @click.stop
        >
        <Button
          v-if="hasMultiple"
          type="button"
          variant="ghost"
          size="icon-lg"
          class="absolute left-2 top-1/2 -translate-y-1/2 text-white hover:bg-white/15 hover:text-white disabled:text-white/30 dark:hover:bg-white/15 dark:hover:text-white"
          :disabled="index <= 0"
          title="上一张（←）"
          aria-label="上一张"
          @click.stop="showImage(index - 1)"
        >
          <ChevronLeft />
        </Button>
        <Button
          v-if="hasMultiple"
          type="button"
          variant="ghost"
          size="icon-lg"
          class="absolute right-2 top-1/2 -translate-y-1/2 text-white hover:bg-white/15 hover:text-white disabled:text-white/30 dark:hover:bg-white/15 dark:hover:text-white"
          :disabled="index >= images.length - 1"
          title="下一张（→）"
          aria-label="下一张"
          @click.stop="showImage(index + 1)"
        >
          <ChevronRight />
        </Button>
      </div>

      <footer class="flex flex-wrap items-center justify-center gap-2 bg-black/40 px-4 py-2.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/20 dark:hover:text-white"
          :disabled="zoom <= MIN_ZOOM"
          @click="zoomOut"
        >
          <Minus />
          缩小
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/20 dark:hover:text-white"
          @click="resetView"
        >
          <RotateCcw />
          重置大小
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          class="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/20 dark:hover:text-white"
          :disabled="zoom >= MAX_ZOOM"
          @click="zoomIn"
        >
          <Plus />
          放大
        </Button>
      </footer>

      <p v-if="current?.alt" class="pointer-events-none px-4 pb-3 text-center text-xs text-white/70">
        {{ current.alt }}
      </p>
    </div>
  </Teleport>
</template>
