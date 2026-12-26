'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { taskMatches, type Shortcut } from '@/lib/navigation';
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
  'finance-sample':'打开财务分析示例，试用一项任务。','workspace-logs':'按时间和操作查询系统日志，排查异常。',
};
const aliases:Record<string,string> = {
  workbench:'首页 聊天 提问 对话', agents:'AI 工作室 智能体 机器人 agent workflow 草稿 工作流项目',
  data:'知识库 数据库 表格 数据源 资料 查询',runs:'历史 报告 查结果 查看结果 运行记录 回放 进度',
  approvals:'审核 同意 签核',models:'大模型 服务商 DeepSeek 添加平台 添加模型 API Key 密钥 测试连接 工具调用 思考',extensions:'扩展 插件市场 技能 skill 主智能体配置',
  'platform-access':'apikey 令牌 API接入 授权空间',accounts:'密码 账户 用户 成员 修改密码 重置密码 新建账号 添加账号',roles:'授权 角色权限',
};

// Keep search and the sidebar on the same permission-filtered list.
export default function WorkspaceShortcuts({items, onNavigate, disabled, canKnowledge, canDatabase}:{
  items:Page[]; onNavigate:(id:string)=>void; disabled:boolean; canKnowledge:boolean; canDatabase:boolean;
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
  const actions:Shortcut[]=items.map(({id,title})=>({id,title,hint:guide[id]||'',keywords:aliases[id]||''}));
  const iconByAction=new Map(items.map(item=>[item.id,item.icon]));
  function add(parent:string,id:string,title:string,hint:string,keywords:string){
    if(!query.trim()||!iconByAction.has(parent))return;
    actions.push({id,title,keywords,hint});
    iconByAction.set(id,iconByAction.get(parent));
  }
  if(canKnowledge)add('data','?page=data&section=knowledge','知识库','打开知识库，上传文档或查找资料。','上传文件 文档切片 导入文档 搜索知识');
  if(canDatabase)add('data','?page=data&section=databases','数据库','打开数据库，创建表格、导入或查询数据。','导入表格 Excel CSV 导入数据 建表');
  add('agents','?page=agents&create=1','新建智能体或工作流','选择要创建的项目类型。','新建工作流 新建智能体 创建工作流 创建智能体');
  const matches=taskMatches(query,actions);
  const go=(id:string)=>{setOpen(false);setQuery('');onNavigate(id);};
  return <>
    <span className="workspace-shortcuts" data-folded={folded}>
      <Button type="text" size="small" icon={folded?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>}
        aria-label={folded?'展开导航':'收起导航'} aria-expanded={!folded} onClick={()=>setFolded(!folded)}/>
      <Button type="text" size="small" icon={<SearchOutlined/>} aria-label="查找功能" className="finder-button" title="查找功能 (Ctrl + K)"
        disabled={disabled} onClick={()=>setOpen(true)}><span>查找功能</span><kbd>Ctrl K</kbd></Button>
    </span>
    <Modal title="查找功能" open={open && !disabled} footer={null} onCancel={()=>{setOpen(false);setQuery('');}}
      afterOpenChange={shown=>{if(shown)input.current?.focus();}}>
      <Input ref={input} value={query} prefix={<SearchOutlined/>} placeholder="输入要做的事，例如查运行记录"
        aria-label="搜索功能" allowClear onChange={e=>setQuery(e.target.value)}
        onPressEnter={e=>{if(!e.nativeEvent.isComposing && matches.length)go(matches[0].id);}}/>
      <div className="workspace-results">
        {matches.map(({id,title,hint})=><button type="button" key={id} onClick={()=>go(id)}>
          {iconByAction.get(id)}<span>{title}<small>{hint}</small></span>
        </button>)}
        {!matches.length && <p role="status">没有找到相关功能。试试“上传文档”“查结果”或“修改密码”。</p>}
      </div>
    </Modal>
  </>;
}
