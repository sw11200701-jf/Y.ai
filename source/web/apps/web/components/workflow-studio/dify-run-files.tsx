'use client';
import {useEffect, useRef, useState} from 'react';
import {currentIdentityEpoch, request} from '@/lib/api';
import {errorMessage} from '@/lib/errors';
import {difyFileInputs} from '@/lib/workflow/dify-files';
import {workflowApi} from '@/lib/workflow/api';
import type {ObjectValue, WorkflowDefinition} from '@/lib/workflow/types';
import styles from './studio.module.css';

type Field = ReturnType<typeof difyFileInputs>[number];
type Props = {workflow: WorkflowDefinition; inputs: ObjectValue; onFile: (name: string, value?: string | string[]) => void; onUploadingChange: (busy: boolean) => void};

export function DifyRunFiles({workflow, inputs, onFile, onUploadingChange}: Props) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [active, setActive] = useState('');
  const [error, setError] = useState('');
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; onUploadingChange(false); }, [onUploadingChange]);
  async function upload(field: Field, file: File) {
    const token = ++generation.current;
    const epoch = currentIdentityEpoch();
    const current = () => token === generation.current && epoch === currentIdentityEpoch();
    setActive(field.name);
    setError('');
    onUploadingChange(true);
    try {
      if (field.kind === 'image') {
        const uploaded = await workflowApi.uploadAttachment(file);
        if (uploaded.media_kind !== 'image') throw new Error('请选择图片文件');
        if (current()) onFile(field.name, [uploaded.id]);
      } else {
        const body = new FormData();
        body.append('file', file);
        const uploaded = await request<{id: string}>('/documents/import', {method: 'POST', body});
        if (current()) onFile(field.name, uploaded.id);
      }
      if (current()) setNames(values => ({...values, [field.name]: file.name}));
    } catch (failure) {
      if (current()) setError(errorMessage(failure));
    } finally {
      if (current()) { setActive(''); onUploadingChange(false); }
    }
  }
  return <>{difyFileInputs(workflow).map(field => <div key={field.name} className={styles.field}>
    <label>{field.label}{field.required && '（必填）'} <input type="file" disabled={!!active}
      accept={field.kind === 'image' ? 'image/png,image/jpeg,image/webp' : field.textOnly ? '.txt,.md' : undefined}
      onChange={event => { const file=event.currentTarget.files?.[0]; event.currentTarget.value=''; if(file) void upload(field,file); }} /></label>
    {field.textOnly && <small>上传 TXT 或 Markdown 证据文件。</small>}
    {active === field.name && <small role="status">正在上传…</small>}
    {inputs[field.name] && <div>{names[field.name] || '已选择文件'} <button type="button" disabled={!!active} onClick={() => onFile(field.name)}>移除</button></div>}
  </div>)}{error && <div role="alert" className={styles.alert}>{error}</div>}</>;
}
