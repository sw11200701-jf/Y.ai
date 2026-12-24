export type FormattedError = { message: string; code?: string; request_id?: string };
type ErrorContext = { endpointIndex?: number };
const labels: Record<string,string> = {
  name:'名称',description:'说明',username:'账号',password:'密码',new_password:'新密码',current_password:'当前密码',
  base_url:'服务地址',path:'相对路径',tool_id:'工具',connection_id:'服务连接',schema_fields:'数据字段',
  file:'文件',text:'消息内容',role:'角色',page_permissions:'界面权限',url:'地址',api_key:'密钥',model:'模型',
  model_id:'模型',model_config_id:'模型',provider_id:'模型平台',tools:'工具调用',timeout_seconds:'等待时间',
  max_tokens:'回答长度',inputs:'输入内容',prompt:'任务要求',nodes:'处理步骤',edges:'步骤之间的连线',
  agent_id:'智能体',workflow_id:'工作流',title:'标题',document_ids:'资料',attachment_ids:'附件',file_id:'文件',
};
const uncertain = '这次操作的结果还没确认。请先查看原来的运行记录，避免重复提交。';
const codes: Record<string,string> = {
  AUTH_REQUIRED:'登录已失效，请重新登录。', SESSION_REVOKED:'登录已失效，请重新登录。',
  INVALID_CREDENTIALS:'账号或密码不正确，请检查后重新输入。',
  LOGIN_RATE_LIMIT:'短时间内登录次数过多，请稍后再试。',
  PASSWORD_CHANGE_REQUIRED:'请先修改密码，再继续操作。',
  FORBIDDEN:'当前账号没有操作权限，请确认工作空间或联系管理员。',
  PERMISSION_DENIED:'当前账号没有操作权限，请确认工作空间或联系管理员。',
  NOT_FOUND:'暂时找不到这项内容。请确认工作空间是否正确，或联系管理员核对查看权限。',
  CSRF_INVALID:'登录验证已过期，请刷新页面后重试。', CSRF_REJECTED:'登录验证已过期，请刷新页面后重试。',
  MODEL_NOT_CONFIGURED:'还没有可用模型。请在“模型管理”里检查模型是否启用，或联系管理员开通使用权限。',
  MODEL_CAPABILITY_UNAVAILABLE:'所选模型暂时不能完成这项任务。请检查所需的工具、图片或语音能力，或换用支持它的模型。',
  MODEL_TIMEOUT:'模型没能在规定时间内回复。请先核对这次运行的结果，必要时减少单次处理的内容。',
  RUN_TIMEOUT:'任务超过了允许的运行时间。请先查看停在哪一步，再考虑减少资料或调整运行时限。',
  AGENT_TIMEOUT:'智能体处理时间过长。请先查看运行进度，再考虑拆分任务。',
  MODEL_ERROR:'模型没有正常回复。请在“模型管理”中测试模型，并核对服务和额度。',
  MODEL_RATE_LIMIT:'模型服务暂时繁忙。请稍后再试，或联系管理员检查可用额度。',
  NODE_UNAVAILABLE:'当前版本还不能执行这一步，请联系项目负责人调整流程。',
  OUTPUT_SCHEMA_MISMATCH:'这一步返回的内容不符合后续要求。请核对输出里是否缺少必填内容，或格式是否有误。',
  OUTCOME_UNKNOWN:uncertain, REQUEST_OUTCOME_UNCONFIRMED:uncertain, LEASE_LOST:uncertain, EFFECT_NOT_REPLAYABLE:uncertain,
  RUN_NOT_RESUMABLE:'这次运行目前不能继续，请先刷新记录，核对最新状态。',
  TRACE_BINDING_INVALID:'这一步的内容还不能和本次运行核对一致，请刷新记录。若仍看不到，请联系管理员。',
  APPROVAL_REQUIRED:'这一步还需要审批，请等指定人员处理后再继续。', APPROVAL_EXPIRED:'审批已过期，请联系任务发起人核对。',
  QUALITY_FAILED:'资料检查未通过，请根据提示修正后再提交。',
  VARIABLE_NOT_FOUND:'缺少这一步要用的内容。请检查上一步的结果和这一步的输入。',
  VARIABLE_TYPE_MISMATCH:'收到的内容格式不符合要求。请检查上一步的输出和这一步的输入是否一致。',
  INVALID_WORKFLOW:'工作流还不能运行。请在画布中检查步骤设置和连线。',
  INVALID_BINDING:'流程引用的资源目前不可用，请检查连接、版本和使用权限。',
  MESSAGE_INPUT_CONFLICT:'消息和已填写的内容不一致，请核对后再发送。',
  MESSAGE_INVALID:'消息格式不符合要求，请检查文字和附件后再发送。',
  TRIGGER_NOT_MATCHED:'这个项目不能处理此类消息，请核对它需要文字、图片还是文件。',
  ATTACHMENT_INVALID:'附件无法使用，请检查文件类型和大小，再重新上传。',
  PAYLOAD_TOO_LARGE:'本次提交的内容太大，请压缩文件或分成几次处理。',
  CONTEXT_BUDGET_EXCEEDED:'内容超过模型一次能读取的长度，请缩短问题或减少附件。',
  NODE_OUTPUT_LIMIT:'这一步生成的内容过长，请减少要返回的内容，或分批处理。',
  ITERATION_LIMIT:'要处理的项目太多，请分批处理，或请项目负责人检查次数限制。',
  AGENT_ROUND_LIMIT:'智能体已达到本次处理的次数上限，请查看已完成的部分，再把任务拆成小步骤。',
  NOT_PUBLISHED:'项目还没有可运行的发布版本，请联系项目负责人发布。',
  DATASET_INVALID:'结果数据表暂时无法使用，请检查数据来源和字段设置。',
  DATASET_LIMIT:'要查看的数据过多，请缩小查询范围。',
  RESOURCE_LIMIT:'这次任务超出了可用资源，请缩小处理范围或联系管理员。',
  QUEUE_FULL:'正在处理的任务较多，请稍后再试。', REQUEST_BUSY:'服务正忙，请稍后重试。',
  SERVICE_UNAVAILABLE:'服务暂不可用，请稍后重试。', INTERNAL_ERROR:'服务遇到问题，请稍后重试。',
  CONFLICT:'内容可能已被修改。请先保留你填写的内容，刷新后再核对。',
  FIELD_DEFINITION_INVALID:'字段配置不符合要求，请检查类型、默认值与位置。',
  PARAMETER_POSITION_INVALID:'参数位置有误，请检查应放在地址、查询条件还是请求正文中。',
  OUTPUT_MAPPING_INVALID:'返回内容和设置不一致，请检查要读取的字段和类型。',
  CONNECTION_BLOCKED:'当前服务地址不允许连接，请联系管理员检查地址和访问设置。',
  TOOL_ERROR:'工具调用未完成，请检查服务连接和返回内容。',
};

function plain(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  if (/^(?:OUTCOME_UNKNOWN|LEASE_LOST|REQUEST_OUTCOME_UNCONFIRMED)\b/.test(raw)) return uncertain;
  if (Object.hasOwn(codes,raw)) return codes[raw];
  if (/capabilities\.tools/.test(raw)) return '当前模型设置无法使用工具。请在“模型管理”核对平台和工具调用设置。';
  if (/networkerror|failed to fetch|fetch failed|econnrefused/i.test(raw)) return '暂时连不上服务，请检查网络连接。';
  if (/traceback|stack trace|<html|<!doctype|api[_-]?key\s*[:=]|authorization\s*[:=]|bearer\s+/i.test(raw)) return '';
  return /[\u3400-\u9fff]/.test(raw) ? raw : '';
}
const fallback = '操作没有完成。请核对填写的内容，仍有问题时请联系管理员。';
export function formatError(error:unknown,context:ErrorContext={}):FormattedError {
  if (!error) return {message:''};
  if (typeof error === 'string') return {message:plain(error) || fallback};
  const e = error as any;
  if (e.errorFields) return {message:''};
  const details = Array.isArray(e.details) ? e.details : Array.isArray(e.error?.details) ? e.error.details : [];
  const value = e.code || e.error?.code;
  const code = typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(value) ? value : undefined;
  const ref = e.request_id || e.error?.request_id;
  const request_id = typeof ref === 'string' && /^[a-f0-9]{32}$/i.test(ref) ? ref : undefined;
  if (e.message === '' && !code && !details.length) return {message:''};
  const messages = details.filter((d:any) => d && typeof d === 'object').map((d:any) => {
    const loc = Array.isArray(d.loc) ? d.loc.filter((x:any)=>x !== 'body') : String(d.field || '').split('.');
    const field = loc.at(-1), type = d.type || d.code || '';
    if (loc.includes('tools') && field === 'description') {
      const index = typeof context.endpointIndex === 'number' ? context.endpointIndex : Number(loc[loc.indexOf('tools')+1]) || 0;
      return '第' + (index + 1) + '个接口的工具说明不能为空';
    }
    if (field === 'password' && (d.context?.min_length === 1 || type === 'missing')) return '请输入密码';
    if (['password','new_password'].includes(field)) return /long/.test(type) ? '密码最多允许128位' : '密码至少需要8位';
    if (field === 'username' && /short/.test(type)) return '账号至少需要3位';
    const label = Object.hasOwn(labels,field) ? labels[field] : '填写内容';
    if (/missing|short/.test(type)) return label + '不能为空或长度不足';
    const custom = plain(d.message);
    if (custom) return label + '：' + custom;
    return label + '不符合要求，请检查后重试';
  });
  const raw = e.message || e.error?.message || '';
  const known = code && Object.hasOwn(codes,code) ? codes[code] : undefined;
  let message = e.status >= 500 ? known || '服务暂时无法完成此操作，请稍后重试。'
    : messages.length ? [...new Set(messages)].join('。') : known || plain(raw) || fallback;
  if (e.name === 'AbortError') message = '操作已取消或登录身份已变化。';
  if (e instanceof TypeError || /fetch failed|failed to fetch|networkerror|econnrefused/i.test(raw)) message = '暂时无法连接服务，请检查网络连接。';
  if (e.name === 'TimeoutError') message = '等待服务回复超时，请先确认操作是否已完成。';
  if (known === uncertain) message = uncertain;
  return {message,...(code?{code}:{}),...(request_id?{request_id}:{})};
}
export function errorMessage(error:unknown,context?:ErrorContext){return formatError(error,context).message;}
