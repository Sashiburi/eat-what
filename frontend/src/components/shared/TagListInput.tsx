import { Input, Tag } from 'antd';
import { useState } from 'react';

export interface TagListInputProps {
  label: string;
  values: string[];
  disabled?: boolean;
  /** 单项最大长度（默认 30，与后端 textList 一致） */
  maxLength?: number;
  /** 最多项数（默认 30） */
  max?: number;
  placeholder?: string;
  onChange: (values: string[]) => void;
}

/**
 * 字符串数组输入（回车添加、点 Tag 关闭按钮删除）。
 * 菜品表单（食材/口味/营养）与成员偏好（口味标签/常用备注）共用。
 */
export function TagListInput({
  label,
  values: rawValues,
  disabled = false,
  maxLength = 30,
  max = 30,
  placeholder = '输入后回车添加',
  onChange,
}: TagListInputProps) {
  const [draft, setDraft] = useState('');
  // 组件级防御：服务端字段缺失时也不崩溃（契约差异曾导致整页白屏）
  const values = Array.isArray(rawValues) ? rawValues : [];

  const add = () => {
    const value = draft.trim();
    if (!value || values.length >= max || values.includes(value)) {
      setDraft('');
      return;
    }
    onChange([...values, value]);
    setDraft('');
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-ink-muted">{label}</span>
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {values.map((value) => (
            <Tag
              key={value}
              closable={!disabled}
              onClose={() => onChange(values.filter((item) => item !== value))}
            >
              {value}
            </Tag>
          ))}
        </div>
      ) : null}
      <Input
        value={draft}
        maxLength={maxLength}
        disabled={disabled || values.length >= max}
        placeholder={values.length >= max ? `最多 ${max} 项` : placeholder}
        aria-label={`添加${label}`}
        onChange={(event) => setDraft(event.target.value)}
        onPressEnter={add}
      />
    </div>
  );
}
