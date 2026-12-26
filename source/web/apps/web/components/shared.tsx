'use client';
import {useEffect,useRef} from 'react';
import { Alert, Tag, Typography } from 'antd';
import { formatError, type FormattedError } from '@/lib/errors';
import ArtifactFileCards from './artifact-file-cards';
export const statusNames: Record<string, string> = { enabled:'已启用',inactive:'未启用', uploaded:'已上传', parsing:'正在读取', parsed:'已读取', ready:'已就绪', processing:'处理中', indexed:'可以检索', importing:'正在导入', imported:'已导入', archived:'已归档', revoked:'已撤销',expired:'已过期',closed:'已关闭', unconfirmed:'等待确认', partial:'部分完成', blocked:'暂时无法继续', error:'未完成', 'pending_review':'待核查', 'pending_approval':'等待审批', unsupported:'暂不支持', unavailable:'暂不可用', denied:'未获授权', pending: '等待处理', approved:'审批已通过', rejected:'已驳回', skipped:'已跳过', completed:'已完成', queued: '等待执行', running: '执行中', resuming: '正在恢复', paused: '已暂停', waiting_approval: '等待审批', outcome_unknown: '结果待确认', succeeded: '已完成', failed: '执行失败', cancelled: '已取消', interrupted: '已中断', published: '已发布', active: '使用中', deleted: '已移入回收站', disabled: '已停用', draft: '草稿', valid: '校验通过', validated: '校验通过', invalid: '校验失败', preview: '待发布', committed: '已发布' };
export function Status({ value }: { value: string }) { return <Tag color={['succeeded', 'published', 'committed', 'valid', 'validated'].includes(value) ? 'success' : ['failed', 'invalid', 'interrupted'].includes(value) ? 'error' : ['running', 'queued'].includes(value) ? 'processing' : 'default'}>{Object.hasOwn(statusNames,value) ? statusNames[value] : /[\u3400-\u9fff]/.test(value) ? value : '状态待确认'}</Tag>; }
export function SupportReference({ value }: { value?: string }) {
  return value && /^[a-f0-9]{32}$/i.test(value) ? <details style={{fontSize:13,overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer'}}>查看查询编号</summary>
    <Typography.Text type="secondary" copyable={{text:value}}>{value}</Typography.Text>
  </details> : null;
}
export function ErrorBanner({ error }: { error?: string | FormattedError }) {
  const value=formatError(error);
  const banner=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const node=banner.current;
    if(!node||!value.message)return;
    const host=node.closest('.ant-modal-wrap,.ant-drawer-body,main.content');
    if(!host)return;
    const frame=requestAnimationFrame(()=>{
      if(!node.isConnected||!node.getClientRects().length)return;
      if(host.matches('main.content')&&document.querySelector('.ant-modal-wrap:not([style*="display: none"]),.ant-drawer-open'))return;
      const box=node.getBoundingClientRect(),area=host.getBoundingClientRect();
      if(box.top<Math.max(0,area.top)||box.bottom>Math.min(innerHeight,area.bottom)){
        node.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    });
    return()=>cancelAnimationFrame(frame);
  },[value.message,value.request_id]);
  return value.message?<div ref={banner} className="error-banner" style={{scrollMarginBlock:12}}>
    <Alert type="error" showIcon message={value.message.includes('避免重复')?'请先核对操作结果':'操作未完成'}
      description={<>{value.message}<SupportReference value={value.request_id}/></>}/>
  </div>:null;
}
export function JsonView({ value }: { value: unknown }) { return <pre className="json-view">{JSON.stringify(value, null, 2)}</pre>; }
export function Artifacts({items,onError,runId}:{items:unknown[];onError:(message:string)=>void;runId?:string}){return <ArtifactFileCards items={items} runId={runId} onError={onError}/>;}
export function PageTitle({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) { return <div className="page-title"><div className="page-title-copy"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action && <div className="page-title-actions">{action}</div>}</div>; }
