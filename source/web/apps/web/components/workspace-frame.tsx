'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Input, Modal, type InputRef } from 'antd';
import { MenuFoldOutlined, MenuUnfoldOutlined, SearchOutlined } from '@ant-design/icons';

type Page = {id: string; title: string; icon: ReactNode};
const guide:Record<string,string> = {
  workbench:'选择助手，输入要解决的问题或任务。', agents:'创建智能体、编排工作流，或打开项目的运行记录。',
  data:'上传文档到知识库，或导入表格到数据库。', runs:'按项目查历史记录，点开一次运行查看每一步的输入和结果。',
  approvals:'查看需要你处理的申请，核对资料后同意或拒绝。', plugins:'连接外部服务，配置可调用的工具。',
  extensions:'选择主智能体的模型，管理插件和技能。', models:'添加模型服务，检查连接并设置使用范围。',
  'platform-access':'新建 API 密钥，设置可访问的空间、资源和执行权限。',
  'api-docs':'查看接口用法、请求参数和调用示例。', accounts:'管理成员、重置密码或更改自己的登录设置。',
  roles:'按角色分配权限，控制能看到和使用的功能。','chunker-settings':'设置长文档拆分和检索的方式。',
  'workspace-logs':'按时间和操作查询系统日志，排查异常。',
};
const aliases:Record<string,string> = {
  workbench:'首页 聊天 提问 对话', agents:'AI 工作室 智能体 机器人 agent workflow 草稿 工作流项目',
  data:'知识库 数据库 表格 上传文件 导入数据 文档 查询',runs:'历史 报告 查结果 查看结果 运行记录 回放 进度',
  approvals:'审核 同意 签核',models:'大模型 服务商 DeepSeek',extensions:'扩展 插件市场 技能 skill 配置主智能体模型',
  'platform-access':'apikey 令牌 API接入 授权空间',accounts:'密码 账户 用户 成员',roles:'授权 角色权限',
};

// Keep the original navigation visible. Search only the same authorized entries.
export default function WorkspaceShortcuts({items, onNavigate, disabled}:{
  items:Page[]; onNavigate:(id:string)=>void; disabled:boolean;
}) {
  const [open,setOpen] = useState(false);
  const [folded,setFolded] = useState(false);
  const [query,setQuery] = useState('');
  const input = useRef<InputRef>(null);
  useEffect(()=>{
    if(disabled){ setOpen(false); return; }
    function keys(event:KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='k') return;
      if (document.querySelector('.ant-modal-wrap:not([style*="display: none"]), .ant-drawer-open')) return;
      event.preventDefault(); setOpen(true);
    }
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[disabled]);
  const matches=items.filter(({id,title})=>[title,guide[id],aliases[id]].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const go=(id:string)=>{setOpen(false);setQuery('');onNavigate(id);};
  return <>
    <span className="workspace-shortcuts" data-folded={folded}>
      <Button type="text" size="small" icon={folded?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>}
        aria-label={folded?'展开导航':'收起导航'} aria-expanded={!folded} onClick={()=>setFolded(!folded)}/>
      <Button type="text" size="small" icon={<SearchOutlined/>} aria-label="查找功能" title="查找功能 (Ctrl + K)"
        disabled={disabled} onClick={()=>setOpen(true)}/>
    </span>
    <Modal title="查找功能" open={open && !disabled} footer={null} onCancel={()=>{setOpen(false);setQuery('');}}
      afterOpenChange={shown=>{if(shown)input.current?.focus();}}>
      <Input ref={input} value={query} prefix={<SearchOutlined/>} placeholder="输入要做的事，例如查运行记录"
        aria-label="搜索功能" allowClear onChange={e=>setQuery(e.target.value)}
        onPressEnter={e=>{if(!e.nativeEvent.isComposing && matches.length)go(matches[0].id);}}/>
      <div className="workspace-results">
        {matches.map(({id,title,icon})=><button type="button" key={id} onClick={()=>go(id)}>
          {icon}<span>{title}<small>{guide[id]}</small></span>
        </button>)}
        {!matches.length && <p role="status">没有匹配的功能，请换个关键词。</p>}
      </div>
    </Modal>
  </>;
}
