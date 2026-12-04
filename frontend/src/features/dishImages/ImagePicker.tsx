import { App as AntdApp, Button, Modal, Pagination } from 'antd';
import { ImagePlus, Trash2, UtensilsCrossed } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage } from '@/api/errorMessages';
import { cn } from '@/utils/cn';
import { useDishImages, useUploadDishImage } from '@/features/manage/api';
import { DISH_IMAGE_ACCEPT, precheckDishImage } from './upload';

const PICKER_PAGE_SIZE = 12;

export interface ImagePickerProps {
  familyId: string;
  /** 当前选中的 imageId（null = 未设置，使用占位图） */
  value: string | null;
  /** 已保存菜品的展示地址：用于在图片不在当前页时仍能预览 */
  previewUrl?: string | null;
  disabled?: boolean;
  onChange: (imageId: string | null) => void;
}

/**
 * 菜品表单的图片选择（plan.md Phase 5）：
 * 支持「上传新图片」或「从图片库选择」，统一提交 imageId；未设置时使用占位图。
 */
export function ImagePicker({
  familyId,
  value,
  previewUrl,
  disabled = false,
  onChange,
}: ImagePickerProps) {
  const { message } = AntdApp.useApp();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const imagesQuery = useDishImages(familyId, page, PICKER_PAGE_SIZE);
  const uploadImage = useUploadDishImage(familyId);

  const images = imagesQuery.data?.items ?? [];
  const total = imagesQuery.data?.total ?? 0;
  const currentPreview =
    uploadedUrl ?? images.find((image) => image.dishImageId === value)?.url ?? previewUrl ?? null;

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
        onSuccess: (result) => {
          setProgress(null);
          setUploadedUrl(result.url);
          onChange(result.dishImageId);
          message.success('图片已上传并选中');
        },
        onError: (error) => {
          setProgress(null);
          message.error(errorMessage(error));
        },
      },
    );
  };

  return (
    <div className="flex items-center gap-3">
      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-brand-soft">
        {currentPreview ? (
          <img src={currentPreview} alt="菜品图片" className="h-full w-full object-cover" />
        ) : (
          <UtensilsCrossed size={24} className="text-brand-ink" aria-hidden="true" />
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            size="small"
            icon={<ImagePlus size={16} />}
            loading={uploadImage.isPending}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress !== null ? `上传中 ${progress}%` : '上传新图片'}
          </Button>
          <Button
            size="small"
            disabled={disabled}
            onClick={() => {
              setPage(1);
              setPickerOpen(true);
            }}
          >
            从图片库选择
          </Button>
          {value ? (
            <Button
              size="small"
              type="text"
              icon={<Trash2 size={16} />}
              disabled={disabled}
              aria-label="清除已选图片"
              onClick={() => {
                setUploadedUrl(null);
                onChange(null);
              }}
            />
          ) : null}
        </div>
        <p className="text-xs text-ink-muted">未设置时使用统一占位图</p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={DISH_IMAGE_ACCEPT}
        className="hidden"
        aria-label="选择菜品图片文件"
        onChange={(event) => handleFile(event.target.files)}
      />

      <Modal
        open={pickerOpen}
        title="从图片库选择"
        footer={null}
        centered
        onCancel={() => setPickerOpen(false)}
      >
        {images.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-muted">
            图片库还是空的，先上传一张图片吧。
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-2">
              {images.map((image) => {
                const active = image.dishImageId === value;
                return (
                  <button
                    key={image.dishImageId}
                    type="button"
                    aria-pressed={active}
                    aria-label={`选择图片 ${image.originalName}`}
                    onClick={() => {
                      setUploadedUrl(null);
                      onChange(image.dishImageId);
                      setPickerOpen(false);
                    }}
                    className={cn(
                      'overflow-hidden rounded-lg border transition-colors',
                      active ? 'border-brand ring-2 ring-brand' : 'border-line hover:border-brand',
                    )}
                  >
                    <img
                      src={image.url}
                      alt={image.originalName}
                      loading="lazy"
                      className="aspect-square w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>

            {total > PICKER_PAGE_SIZE ? (
              <Pagination
                className="self-center"
                current={page}
                pageSize={PICKER_PAGE_SIZE}
                total={total}
                showSizeChanger={false}
                onChange={setPage}
              />
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  );
}
