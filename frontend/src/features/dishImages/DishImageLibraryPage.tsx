import { App as AntdApp, Button, Pagination, Progress } from 'antd';
import { ImagePlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import type { DishImage } from '@/api/types';
import { ConfirmActionModal } from '@/components/shared/ConfirmActionModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { useSession } from '@/features/auth/session';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useDeleteDishImage, useDishImages, useUploadDishImage } from '@/features/manage/api';
import { DISH_IMAGE_ACCEPT, formatFileSize, precheckDishImage } from './upload';

const PAGE_SIZE = 20;

/**
 * 家庭图片库（spec.md §9.7 / plan.md Phase 5）：
 * 上传（前端预检 + 进度）、分页浏览、引用计数与删除保护（被引用不可删除）。
 */
export function DishImageLibraryPage() {
  const { member } = useSession();
  const { message } = AntdApp.useApp();
  const familyId = member?.familyId ?? '';
  const [page, setPage] = useState(1);
  const [progress, setProgress] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DishImage | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const imagesQuery = useDishImages(familyId, page, PAGE_SIZE);
  const uploadImage = useUploadDishImage(familyId);
  const deleteImage = useDeleteDishImage(familyId);

  const handleFile = (files: FileList | null) => {
    const file = files?.[0];
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;

    const check = precheckDishImage(file);
    if (!check.ok) {
      message.error(check.message);
      return;
    }

    setProgress(0);
    uploadImage.mutate(
      { file, onProgress: setProgress },
      {
        onSuccess: () => {
          setProgress(null);
          setPage(1);
          message.success('图片已上传');
        },
        onError: (error) => {
          setProgress(null);
          message.error(errorMessage(error));
        },
      },
    );
  };

  const handleDelete = () => {
    if (!pendingDelete) return;
    deleteImage.mutate(pendingDelete.dishImageId, {
      onSuccess: () => {
        setPendingDelete(null);
        message.success('图片已删除');
      },
      onError: (error) => {
        setPendingDelete(null);
        message.error(errorMessage(error));
        void imagesQuery.refetch();
      },
    });
  };

  if (imagesQuery.isPending) {
    return <SplashScreen hint="正在加载图片库…" />;
  }

  if (imagesQuery.isError) {
    return (
      <ErrorState
        title="图片库加载失败"
        error={imagesQuery.error}
        onRetry={() => void imagesQuery.refetch()}
      />
    );
  }

  const { items, total } = imagesQuery.data;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border border-dashed border-line p-4 text-center">
        <input
          ref={inputRef}
          type="file"
          accept={DISH_IMAGE_ACCEPT}
          className="hidden"
          aria-label="选择图片文件"
          onChange={(event) => handleFile(event.target.files)}
        />
        <Button
          type="primary"
          icon={<ImagePlus size={16} />}
          loading={uploadImage.isPending}
          onClick={() => inputRef.current?.click()}
        >
          上传图片
        </Button>
        <p className="mt-2 text-xs text-ink-muted">支持 JPEG / PNG / WebP，单张不超过 2MB</p>
        {progress !== null ? (
          <Progress className="mt-2" percent={progress} size="small" status="active" />
        ) : null}
      </div>

      {items.length === 0 ? (
        <EmptyState title="图片库还是空的" description="上传一张菜品图片，之后可以在菜品里直接选用。" />
      ) : (
        <>
          <p className="text-xs text-ink-muted">共 {total} 张 · 被菜品引用的图片不能删除</p>
          <div className="grid grid-cols-3 gap-2">
            {items.map((image) => {
              const inUse = image.referenceCount > 0;
              return (
                <div
                  key={image.dishImageId}
                  className="overflow-hidden rounded-lg border border-line bg-surface"
                >
                  <img
                    src={image.url}
                    alt={image.originalName}
                    loading="lazy"
                    className="aspect-square w-full object-cover"
                  />
                  <div className="flex flex-col gap-1 p-2">
                    <p className="truncate text-xs text-ink-muted" title={image.originalName}>
                      {image.width}×{image.height} · {formatFileSize(image.size)}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {inUse ? `被 ${image.referenceCount} 道菜引用` : '未被引用'}
                    </p>
                    <Button
                      size="small"
                      danger
                      disabled={inUse}
                      onClick={() => setPendingDelete(image)}
                    >
                      {inUse ? '引用中' : '删除'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {total > PAGE_SIZE ? (
            <Pagination
              className="self-center"
              current={page}
              pageSize={PAGE_SIZE}
              total={total}
              showSizeChanger={false}
              onChange={setPage}
            />
          ) : null}
        </>
      )}

      <ConfirmActionModal
        open={pendingDelete !== null}
        title="删除这张图片？"
        description="删除后无法恢复；已被菜品引用的图片不能删除。"
        confirmText="删除"
        danger
        loading={deleteImage.isPending}
        onConfirm={handleDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
