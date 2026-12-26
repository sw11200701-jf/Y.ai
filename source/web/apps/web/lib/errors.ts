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
  CSRF_INVALID:'登录验证已过期，请先保留填写的内容，再刷新页面。', CSRF_REJECTED:'登录验证已过期，请先保留填写的内容，再刷新页面。',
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

// Codes with the same recovery steps share a message. Never show request bodies or credentials.
const guidance: [string,string][] = [
  ['ALREADY_INITIALIZED','管理员已经创建，请返回登录页面，用已有账号登录。'],
  ['USERNAME_TAKEN','这个账号名已有人使用。请换一个名字，或在账号列表里查找已有成员。'],
  ['PASSWORD_REUSED','新密码与原密码相同，请换一个新密码。'],
  ['WEAK_PASSWORD','密码不符合要求。请按密码框下方的提示设置。'],
  ['CREDENTIALS_CHANGED','密码已更改，请用新密码重新登录。'],
  ['SESSION_POLICY_INVALID','请检查登录有效时间和闲置时间，闲置时间不能超过登录有效时间。'],
  ['LAST_SUPER_ADMIN','至少要保留一位可登录的超级管理员。请先安排其他管理员接手。'],
  ['SUPER_ADMIN_PROTECTED ROLE_RECOVERY_PROTECTED BUILTIN_ROLE_PROTECTED','需要保留管理权限，避免所有成员都无法管理账号。请检查角色或账号设置。'],
  ['INVALID_ROLE_SET ROLE_NOT_FOUND','请从角色列表中重新选择有效角色。'],
  ['ROLE_IN_USE','还有账号在使用这个角色。请先为这些账号更换角色。'],
  ['ROLE_GRANT_DENIED PERMISSION_GRANT_DENIED INVALID_PERMISSION','你不能分配这项权限。请取消该项，或请有授权权限的管理员处理。'],
  ['ROLE_POLICY_INVALID RESOURCE_KIND_DENIED INVALID_DATA_RESOURCE INVALID_DATA_ACTION','请核对资源类型和访问范围，移除不适用的权限。'],
  ['WORKSPACE_DENIED PROJECT_SCOPE_DENIED','当前账号不能访问这个工作空间或项目，请确认使用的账号或联系负责人。'],
  ['EXECUTE_DENIED','你可以看到这个项目，但暂时不能运行。请联系项目负责人开通运行权限。'],
  ['SELF_APPROVAL_DENIED','不能审批自己发起的任务。请由其他指定审批人处理。'],
  ['APPROVER_UNAVAILABLE APPROVAL_AUTHORITY_REVOKED','当前审批人无法处理此申请，请联系负责人核对审批人和审批权限。'],
  ['APPROVAL_DECLINED','审批未通过。请查看审批意见，和负责人确认下一步。'],
  ['APPROVAL_MISMATCH APPROVAL_ALREADY_DECIDED RUN_NOT_WAITING_APPROVAL','这条申请的状态已变化，请刷新“待我审批”查看处理结果，避免重复审批。'],
  ['ALREADY_ISSUED DOCUMENT_JOB_OUTCOME_UNKNOWN RETAINED_UNKNOWN_NO_REPLAY RETAINED_INTENT_UNVERIFIABLE',uncertain],
  ['IDEMPOTENCY_CONFLICT APP_IDEMPOTENCY_CONFLICT FILE_IDEMPOTENCY_CONFLICT IDEMPOTENCY_INVALID','已有操作使用了相同的请求编号。请先核对原操作和结果，避免重复提交。'],
  ['TOOL_TIMEOUT TURN_TIMEOUT','等待回复的时间过长。请先核对原任务的处理结果，避免重复提交。'],
  ['RUN_NOT_ACTIVE RUN_STATE_CHANGED INVALID_EXECUTION_STATE','这次运行的状态已变化，请刷新运行记录查看最新结果。'],
  ['RUN_LIST_SCOPE_INVALID','暂时无法按这个项目查找记录。请返回全部运行，从列表中选择。'],
  ['RUN_LIMIT CONCURRENCY_LIMIT_TYPE','当前可执行的任务或步骤已达上限，请先查看正在运行的任务。'],
  ['HARNESS_UNAVAILABLE PROJECT_MODEL_REQUIRED','请在工作台打开“配置主智能体模型”，选择已启用、支持工具调用的模型。若没有可选项，请检查模型管理或联系管理员。'],
  ['PROJECT_SEARCH_REQUIRED PROJECT_EXISTS','工作空间中可能有类似项目，请先在 AI 工作室搜索，确认是否可以直接使用。'],
  ['PROJECT_NOT_RUNNABLE PROJECT_PLAN_INVALID AGENT_WORKFLOW_REQUIRED','请在 AI 工作室打开项目，检查是否已保存、配置完整并具备运行条件。'],
  ['HARNESS_SOURCE_UNGOVERNED EXTENSION_UNAVAILABLE','这项工具或资料暂不可用。请检查是否已启用，以及当前账号能否使用。'],
  ['MODEL_CREDENTIAL_MISSING MODEL_CREDENTIAL_UNAVAILABLE','模型平台还没有可用密钥。请在“模型管理”打开对应平台，保存密钥后测试连接。'],
  ['MODEL_UNREACHABLE MODEL_RESOLVER_TIMEOUT MODEL_RESOLVER_TRANSPORT_FAILED','暂时连不上模型平台。请核对服务地址和网络，再到“模型管理”测试连接。'],
  ['MODEL_PRIVATE_NETWORK_FORBIDDEN','这是内部网络地址，请联系超级管理员核准此连接。'],
  ['MODEL_NOT_AVAILABLE MODEL_DISABLED MODEL_PROVIDER_UNAVAILABLE','请在“模型管理”确认平台和模型都已启用，并核对当前账号的使用权限。'],
  ['MODEL_REVIEW_PENDING MODEL_PROVIDER_PENDING','正在等待审批。平台和模型都通过后才能使用，请在“模型管理”查看进度。'],
  ['MODEL_REVIEW_NOT_PENDING','这项申请已经处理，请刷新申请列表查看结果。'],
  ['MODEL_VERSION_CHANGED MODEL_REBIND MODEL_ID_AMBIGUOUS','模型设置已变化。请保留当前输入，刷新模型列表并确认要使用的版本。'],
  ['MODEL_IN_USE ASSET_IN_USE','还有其他项目正在使用它。请先在引用它的项目中更换或移除关联。'],
  ['MODEL_PUBLIC_CHILD_EXISTS','这个平台下仍有公开模型，请先调整这些模型的使用范围。'],
  ['MODEL_PUBLIC_PROVIDER_REQUIRED','如需共享模型，请先将对应模型平台设为公开。'],
  ['MODEL_PUBLIC_REQUIRED','超级管理员需要使用公开范围。请检查平台和模型的共享设置。'],
  ['MODEL_VISIBILITY_INVALID MODEL_VISIBILITY_SEPARATE MODEL_VISIBILITY_UNCHANGED','请先保存其他修改，再单独申请变更使用范围。'],
  ['MODEL_PARAMETER_UNSUPPORTED','模型不支持当前参数。请恢复默认参数，或选择支持这些设置的模型。'],
  ['MODEL_REASONING_CONTINUATION_UNSUPPORTED MODEL_REASONING_PROFILE_INVALID MODEL_REASONING_PROFILE_MISMATCH','当前思考设置和模型不匹配。请在“模型管理”核对模型类型和工具调用支持。'],
  ['MODEL_CONTINUATION_INVALID MODEL_TOOL_BATCH_INVALID MODEL_TEST_INCOMPLETE','模型回复不完整。请先核对已执行的工具，再到“模型管理”测试这个模型。'],
  ['MODEL_VISION_DISABLED MODEL_VISION_NOT_CONFIGURED MODEL_VISION_PROFILE_INVALID MODEL_VISION_PROFILE_MISMATCH','当前模型无法读取图片。请检查图片识别设置，或换用支持图片的模型。'],
  ['VISION_IMAGE_INVALID VISION_INPUT_INVALID VISION_IMAGE_LIMIT','请检查图片格式、大小和数量，或换一张清晰的图片。'],
  ['VISION_INPUT_NOT_AUTHORIZED','没有权限使用这张图片，请核对图片的来源和可见范围。'],
  ['MODEL_TRIAL_INPUT_INVALID','请检查测试问题、示例图片和回答长度后再测试。'],
  ['MODEL_LIST_INVALID','没有读到可用的模型列表，请打开对应平台检查连接和模型名称。'],
  ['HTTPS_REQUIRED APP_BASE_URL_INVALID','请填写完整的安全服务地址，例如 https://example.com 。'],
  ['APP_API_DISABLED APP_API_NOT_READY FEATURE_UNAVAILABLE MODEL_DOCUMENT_CONTROL_UNAVAILABLE','此功能暂时无法使用，请联系管理员确认服务是否已启用。'],
  ['TOOL_ORIGIN_OUTSIDE_DEPLOYMENT TOOL_ORIGIN_POLICY_CHANGED MODEL_NETWORK_POLICY_CHANGED','服务地址超出了允许访问的范围，请联系管理员核对连接设置。'],
  ['CREDENTIAL_LOCATION_INVALID AUTH_SCHEME_NOT_ALLOWED EXECUTION_SECRET_REJECTED','请将密钥放在专用的认证设置中，不要填入网址、普通参数或任务内容。'],
  ['CREDENTIAL_STORE_BUSY','暂时无法保存密钥。请先查看平台或连接的最新状态，确认是否已保存。'],
  ['CURL_IMPORT_INVALID','请粘贴一条完整的 curl 请求，移除密钥和密码后再预览。'],
  ['CURL_CONFIRM_CONFLICT CURL_PREVIEW_CHANGED FILE_SOURCE_CHANGED FILE_PREVIEW_EXPIRED FILE_PREVIEW_UNAVAILABLE CONFIRMATION_EXPIRED','预览内容已变化或过期，请重新预览并核对，再确认导入。'],
  ['NATIVE_NOT_INSTALLED NATIVE_NOT_IN_CATALOG NATIVE_VERSION_CONFLICT NATIVE_INCOMPATIBLE NATIVE_RUNTIME_MISSING','请在插件市场确认已安装兼容的版本，并检查运行环境是否可用。'],
  ['NATIVE_DOWNLOAD_FAILED NATIVE_BUSY','插件暂未安装完成，请查看安装进度和网络连接。'],
  ['SKILL_VERSION_IMMUTABLE SKILL_VERSION_MISMATCH SKILL_ARCHIVED','原技能版本已锁定或归档。请在技能管理中选择可用版本，或创建新版本。'],
  ['SKILL_PACKAGE_INVALID','请检查技能包中的说明文件、目录结构和文件大小。'],
  ['BUILTIN_AGENT_PROTECTED','这是系统内置的智能体。请保留它的基础功能，只调整可编辑的设置。'],
  ['WORKFLOW_REVISION_REQUIRED WORKFLOW_REVISION_CONFLICT','工作流的保存版本已变化。请先保留本次修改，打开最新版核对后再保存。'],
  ['AGENT_CONFIG_CHANGED SESSION_POLICY_CONFLICT ROLE_CONFLICT RESOURCE_POLICY_CONFLICT SKILL_REVISION_CONFLICT USER_VARIABLE_REVISION_CONFLICT BUILTIN_CONFIG_CONFLICT BUILTIN_CONFIG_CHANGED DATA_REVISION_CONFLICT DATA_BINDING_CONFLICT APP_REVISION_CONFLICT PLATFORM_KEY_CONFLICT PRECONDITION_REQUIRED','已有其他修改。请先保留当前填写的内容，再刷新列表核对最新版，以免覆盖。'],
  ['ASSET_PUBLISH_OWNER_REQUIRED','只有项目负责人可以发布。请先保存草稿，再请负责人发布。'],
  ['ASSET_AGENT_VERSION_REQUIRED','请先发布流程中使用的智能体，再发布这个工作流。'],
  ['ASSET_NESTED_WORKFLOW_AGENT ASSET_LINKED_WORKFLOW','请回到工作台，选择与这个工作流关联的智能体运行。'],
  ['ASSET_AUDIENCE_INVALID','请从当前工作空间选择可用的成员或角色。'],
  ['PUBLICATION_DISABLED APP_DISABLED APP_VERSION_UNAVAILABLE APP_PUBLISHED_VERSION_REQUIRED','当前版本未发布或已停用。请在项目中检查发布状态，选择已启用的版本。'],
  ['PUBLICATION_CHANGED PUBLICATION_CONFLICT ASSET_PUBLICATION_CONFLICT PUBLICATION_DEPENDENCY_CHANGED APP_DEPENDENCY_CHANGED APP_DEPENDENCY_INVALID ASSET_DEPENDENCY_ARCHIVED APP_RELEASE_INVALID','项目或关联资源有变化。请先核对发布版本、模型和工具，再决定是否重新发布。'],
  ['APP_SCOPE_DENIED APP_RESOURCE_GRANT_REQUIRED APP_EXPORT_GRANT_REQUIRED APP_AUTHORITY_INVALID APP_PRINCIPAL_REVOKED PLATFORM_WRITE_DENIED PLATFORM_SUBJECT_REVOKED PLATFORM_GRANTOR_REVOKED PLATFORM_GRANT_DENIED PLATFORM_FILE_DENIED','接入方没有这项操作的权限。请核对密钥所属账号、工作空间和资源授权。'],
  ['PLATFORM_GRANT_INVALID','请检查授权的空间、资源和可执行操作，删除重复的授权项。'],
  ['PLATFORM_KEY_OWNER_IMMUTABLE','已有密钥不能更换所属账号。如需更换，请为新账号单独创建密钥。'],
  ['PLATFORM_KEY_INVALID PLATFORM_KEY_REVOKED APP_KEY_INVALID','接入密钥不可用，请核对使用的是哪一把密钥，以及它是否已停用或更换。'],
  ['PLATFORM_TOKEN_REQUIRED PLATFORM_TOKEN_INVALID PLATFORM_TOKEN_REVOKED','访问令牌无效或已过期。请确认平台密钥有效，再获取新的访问令牌。'],
  ['APP_TOKEN_RESERVATION_REQUIRED APP_QUOTA_EXCEEDED','本次调用需要的额度超出设置。请核对可用额度和每次调用的预留量。'],
  ['APP_FILE_POLICY_REQUIRED APP_FILE_POLICY_DENIED','请在 API 接入配置中核对允许传入或生成的文件类型和大小。'],
  ['APP_SCHEMA_INVALID APP_SCHEMA_REQUIRED APP_CONSTRAINT_INVALID APP_INPUT_INVALID APP_INVOCATION_INVALID','请对照已发布版本的输入示例，检查必填项和内容格式。'],
  ['APP_OUTPUT_INVALID','返回内容与发布时约定的格式不符。请核对项目输出和接入配置。'],
  ['APP_CONVERSATION_BUSY FILE_CONFIRM_BUSY KNOWLEDGE_PROCESSING','已有操作正在处理。请等待完成并查看原任务，避免重复提交。'],
  ['APP_REQUEST_TOO_LARGE DOCUMENT_TOO_LARGE FILE_LIMIT DOCUMENT_LIMIT CSV_LIMIT KNOWLEDGE_LIMIT SLICING_PARSE_LIMIT','文件大小或内容数量超过限制。请缩小文件，或分成多份处理。'],
  ['DOCUMENT_NO_TEXT SLICING_PARSE_EMPTY','没有读取到文字。请检查文件是否为空，扫描件请先识别图片中的文字。'],
  ['DOCUMENT_FORMAT_MISMATCH SLICING_FORMAT_MISMATCH DOCUMENT_UNSUPPORTED SLICING_FORMAT_UNSUPPORTED DATA_FORMAT_UNSUPPORTED DOCUMENT_INVALID DOCUMENT_PACKAGE_INVALID DOCUMENT_ENCODING PARSE_ERROR SLICING_PARSE_INVALID','无法读取这个文件。请确认可以正常打开，并另存为页面支持的格式后上传。'],
  ['DOCUMENT_NOT_COMMITTED DOCUMENT_NOT_INDEXED DOCUMENT_NOT_PUBLISHED','资料还不能用于检索。请到知识库检查处理进度，核对内容并发布。'],
  ['ATTACHMENT_CHANGED SOURCE_HASH_MISMATCH DIGEST_MISMATCH SNAPSHOT_HASH_MISMATCH KNOWLEDGE_SOURCE_REPLACED DOCUMENT_CONTEXT_CHANGED SLICING_SOURCE_CHANGED CHUNK_AGENT_SOURCE_MISMATCH','文件或资料版本已变化。请重新选择原件，核对预览后再继续。'],
  ['ARTIFACT_NOT_FOUND ARTIFACT_EMPTY SLICING_ASSET_UNAVAILABLE SLICING_ASSET_URL_UNAVAILABLE','找不到可读取的文件。请检查文件是否仍保留，以及当前账号是否有权查看。'],
  ['DOCUMENT_MODEL_CHOICE_CONFLICT DOCUMENT_MODEL_CHOICE_INVALID MODEL_DOCUMENT_POLICY_INVALID MODEL_DOCUMENT_POLICY_CHANGED','请检查文档处理使用的模型，确认它已启用并支持所选的处理方式。'],
  ['DOCUMENT_JOB_TIME_BUDGET_EXHAUSTED DOCUMENT_JOB_TIME_BUDGET_INVALID CHUNK_JOB_BUDGET_EXCEEDED CHUNK_JOB_LIMIT SLICING_BUDGET_EXCEEDED SLICING_BUDGET_INVALID SLICING_ATOMIC_CONTEXT_TOO_LARGE SLICING_CONTEXT_BUDGET_EXCEEDED','本次文档处理超过时间或内容限制。请先查看处理进度，再拆分文档或调整处理上限。'],
  ['SLICING_FINALAUDIT_REQUIRED SLICING_PENDING_REVIEW KNOWLEDGE_CONTENT_AUDIT_FAILED','资料还有需要核对的内容。请在文档详情查看提示并完成检查，再发布。'],
  ['SLICING_IMAGE_REVIEW_REQUIRED SLICING_IMAGE_REVIEW_INVALID SLICING_IMAGE_REVIEW_CONFLICT SLICING_IMAGE_REVIEW_CHANGED','请在图片核查中查看原图，确认提取的内容并保存后再继续。'],
  ['KNOWLEDGE_REVISION_CONFLICT KNOWLEDGE_REVISION_INVALID KNOWLEDGE_SEMANTIC_DRAFT_CONFLICT','资料版本无法对应。请先保留修改，核对资料编号、原件和最新版本。'],
  ['QUERY_FIELD_DENIED DATA_SCOPE_READ_DENIED DATA_SCOPE_DOWNLOAD_DENIED DATA_SCOPE_WRITE_DENIED DATA_SCOPE_EXPORT_DENIED SLICING_SCOPE_DENIED SLICING_IMAGE_REVIEW_DENIED','当前账号无法对这些资料执行此操作，请联系负责人核对资料库及数据范围的授权。'],
  ['DATA_DELEGATION_DENIED DATA_CHILD_SCOPE_DENIED DATA_POLICY_CHANGED DATA_POLICY_INVALID DATA_LEGACY_BINDING DATA_SCOPE_SCHEMA_INVALID','请在“数据授权”核对允许的资料、行列范围和操作。只能分配自己有权授权的范围。'],
  ['DATA_RECYCLE_CONFLICT DATA_ALIAS_READ_ONLY DERIVATION_IMMUTABLE','这项资料当前无法直接修改。请刷新列表，确认选中的是可编辑的版本。'],
  ['QUERY_INVALID QUERY_TYPE_INVALID QUERY_VALUE_INVALID TABLE_INPUT_INVALID FINANCIAL_CONTEXT_MISMATCH BUSINESS_INPUT_REQUIRED','请检查数据来源、查询字段和筛选值，确保字段类型与输入一致。'],
  ['QUERY_LIMIT RESULT_TOO_LARGE DOCUMENT_OUTPUT_LIMIT','结果过多。请缩小日期或筛选范围，分批查看。'],
  ['CSV_INVALID IMPORT_INVALID MAPPING_REQUIRED','请核对表头和每列对应的字段，修正预览中的问题后再导入。'],
  ['SHEET_REQUIRED','请先选择要导入的工作表。'],
  ['CSV_FORMULA_RISK FORMULA_NOT_ALLOWED','表格中含有公式。请把相关单元格粘贴为值后重新导入。'],
  ['DUPLICATE_KEY DUPLICATE_ROW DUPLICATE_FACT DUPLICATE_FIELD','存在重复的名称、编号或记录，请核对并保留正确的一项。'],
  ['MISSING_CELL','请补齐表格中缺少的必填内容。'],
  ['TYPE_BOOLEAN','请填写明确的是或否。'],['TYPE_INTEGER','请填写整数。'],
  ['INVALID_NUMBER TYPE_DECIMAL','请检查数值和小数位数。'],['FORMAT_DATE TYPE_DATE','请填写有效日期，例如 2026-12-25。'],
  ['FORMAT_EMAIL','请填写完整的邮箱地址。'],['MAX_LENGTH','内容太长，请缩短后再填写。'],
  ['FILE_BINDING_UNAVAILABLE BINDING_BLOCKED BINDING_MISSING BINDING_UNRESOLVED BINDING_PREVIEW BINDING_SLOT BINDING_TYPE BINDING_FORMAT DEPENDENCIES_REBIND RESOURCE_REBIND','还有资源没有正确关联。请为标出的步骤重新选择可用的模型、资料或工具。'],
  ['FILE_IMPORT_BLOCKED FILE_EXPORT_BLOCKED ARCHIVE_INVALID ARCHIVE_ENTRY_INVALID ARCHIVE_ENTRY_REQUIRED ARCHIVE_NO_WORKFLOW UNSAFE_YAML','无法处理此工作流文件。请检查文件类型和预览中的问题，或从原项目重新导出。'],
  ['WORKFLOW_MIGRATION_REQUIRED MIGRATION_DRAFT MIGRATION_DRAFT_INVALID MIGRATION_DRAFT_UNAVAILABLE','旧版工作流需要转换。请在导入预览中核对不兼容的步骤，先保存为草稿。'],
  ['INVALID_NODE_FIELDS NODE_DRAFT_INVALID NODE_CONFIG INVALID_NODE_ID NODE_NOT_FOUND UNKNOWN_NODE NODE_MODE_UNSUPPORTED INVALID_NODE_SCOPE','请打开画布上标出的步骤，检查类型、必填设置和输入来源。'],
  ['INVALID_TEST_SCOPE INVALID_TEST_VARIABLE INVALID_INPUT_SCHEMA_TARGET INVALID_INPUT','请补齐试运行需要的输入，核对名称和内容类型。'],
  ['INVALID_CONDITION_GROUP INVALID_CLASSIFIER_EDGE_SOURCE INVALID_CLASSIFIER_EDGE_TARGET CLASSIFICATION_AMBIGUOUS','请检查分支条件和连线，确保每个结果都有明确的下一步。'],
  ['USER_VARIABLE_NOT_FOUND USER_VARIABLE_REFERENCED READONLY_VARIABLE_DECLARATION READONLY_VARIABLE_REFERENCE VARIABLE_WRITE_CONFLICT PARALLEL_STATE_CONFLICT OUTPUT_FIELD_CONFLICT STEP_INPUT_CHANGED','请检查这个值来自哪一步、是否仍被其他步骤使用，并避免同时写入同一个值。'],
  ['EVENT_TIME_INVALID EVENT_TIME_PAST','请将执行时间设为将来的有效时间。'],
  ['EVENT_ENTRY_REQUIRED EVENT_ENTRY_REQUIRES_STANDALONE EVENT_RECEIVER_AMBIGUOUS EVENT_RECEIVER_REQUIRED EVENT_RECEIVER_CHANGED EVENT_SCHEMA_INVALID EVENT_FIELDS_INVALID','请检查触发条件和接收步骤，确认要传入的内容与入口要求一致。'],
  ['DOCUMENT_AGENT_UNSUPPORTED DOCUMENT_TOOL_UNSUPPORTED DOCUMENT_INPUT_INVALID DOCUMENT_RENDER_INVALID DOCUMENT_PATH_INVALID DOCUMENT_RENDER_FAILED DOCUMENT_RENDERER_UNAVAILABLE','文档没有生成。请确认已选择可用的文档工具、填写所需内容并选好输出格式。'],
  ['DOCUMENT_TARGET_EXISTS','已有同名文件。请先核对已有结果，或选择其他文件名。'],
  ['DOCUMENT_EFFECT_REQUIRED EXECUTION_COMPLETION_INVALID EXECUTION_INCOMPLETE APP_ADMISSION_REQUIRED PLATFORM_ADMISSION_REQUIRED CHECKPOINT_INCOMPATIBLE APP_LEDGER_INVALID','暂时无法确认原任务的完整结果。请检查运行记录，避免重复提交。'],
  ['EXECUTION_CONTEXT_REQUIRED EXECUTION_PREFLIGHT_ONLY EXECUTION_MIGRATION_REVIEW_REQUIRED LEGACY_PRESERVATION_FAILED WORKFLOW_STORAGE_UNSUPPORTED APP_STORAGE_UNSUPPORTED BUILTIN_STORAGE_UNSUPPORTED PLATFORM_STORAGE_UNSUPPORTED RBAC_BACKUP_REQUIRED RBAC_MIGRATION_REVIEW_REQUIRED APP_API_MIGRATION_CHANGED APP_API_MIGRATION_INCOMPLETE APP_API_MIGRATION_REVIEW_REQUIRED','当前服务还未准备好。请先保留修改，再联系管理员核对服务版本和数据升级进度。'],
  ['APP_API_BASE_UNSUPPORTED APP_SOURCE_UNSUPPORTED APP_WORKSPACE_ASSET_REQUIRES_PLATFORM RESOURCE_DETAIL_ROUTE_REQUIRED','请在 AI 工作室打开对应项目，从项目中的 API 接入配置查看可用的调用方式。'],
  ['APP_CLIENT_CONFLICT','接入方配置已经变化。请保留填写的内容，刷新接入方列表后再核对。'],
  ['APP_STREAM_EXPIRED','进度连接已过期。请在运行记录打开原任务查看结果，避免重复提交。'],
  ['ENGINE_MISMATCH ENGINE_VALIDATION INVALID_TIMEOUT_POLICY','请核对流程运行方式和时间上限，检查项目中的步骤是否受支持。'],
  ['EVENT_CYCLE DERIVATION_CYCLE','这些步骤相互触发，无法结束。请检查连线或触发关系，去掉重复的路径。'],
  ['EVENT_ACTOR_REVOKED EVENT_ACTOR_UNSUPPORTED EVENT_NOT_FOUND HARNESS_SCOPE_CHANGED NATIVE_ACCESS_INVALID','执行账号、项目或授权已变化。请核对当前账号的可用范围和任务状态。'],
  ['KNOWLEDGE_ID_AMBIGUOUS','找到多份同名资料，请选择要操作的原件或指定版本。'],
  ['KNOWLEDGE_EXPORT_INVALID KNOWLEDGE_TRACE_INVALID KNOWLEDGE_TRACE_TYPE_UNAVAILABLE SLICING_PROVENANCE_UNAVAILABLE','资料和原件暂时无法对应。请到知识库检查文件及发布版本。'],
  ['KNOWLEDGE_REVIEW_POLICY_UNSUPPORTED','所选核查方式暂不可用。请在知识切片配置中核对核查步骤和模型。'],
  ['CHUNK_AGENT_PROMPT_INVALID CHUNK_AGENT_INPUT_INVALID CHUNK_OVERVIEW_INPUT_INVALID','请在知识切片配置中核对处理要求，确认原文和必填内容都已提供。'],
  ['CHUNK_AGENT_COVERAGE_INCOMPLETE CHUNK_AGENT_SPAN_OVERLAP CHUNK_OVERVIEW_COVERAGE_INVALID CHUNK_OVERVIEW_EVIDENCE_INVALID','部分段落遗漏、重复或没有对应原文。请对照原件核查这些段落。'],
  ['CHUNK_AGENT_OUTPUT_INVALID CHUNK_AGENT_RESPONSE_INCOMPLETE CHUNK_OVERVIEW_INVALID SLICING_RESPONSE_INCOMPLETE SLICING_RESULT_INVALID','没有得到完整、可用的分段结果。请查看处理记录并核对原文，必要时缩短单次处理的内容。'],
  ['KNOWLEDGE_SEMANTIC_COMPLETED_READ_INVALID KNOWLEDGE_SEMANTIC_FINALIZER_UNAVAILABLE KNOWLEDGE_SEMANTIC_JOB_INVALID KNOWLEDGE_SEMANTIC_RESULT_INVALID SEMANTIC_COMPLETED_READ_INVALID SEMANTIC_FINALIZER_INVALID SEMANTIC_FINALIZER_UNAVAILABLE SEMANTIC_HISTORY_READ_INVALID SEMANTIC_PLAN_INVALID SEMANTIC_RECEIPT_INVALID SEMANTIC_STEP_INVALID SEMANTIC_STEP_NOT_COMMITTED SLICING_RECEIPT_INVALID SLICING_COMPLETED_READ_INVALID','暂时无法确认文档处理结果。请先在文档详情核对原任务的进度和版本，避免重复提交。'],
  ['SLICING_DOC_ADAPTER_UNAVAILABLE SLICING_OFFICE_ADAPTER_UNAVAILABLE SLICING_FORMAT_UNAVAILABLE','暂时无法转换此文件。请另存为支持的格式，或联系管理员检查文档转换服务。'],
];

for(const [names,message] of guidance){
  for(const name of names.split(' '))codes[name]=message;
}

const categories: [RegExp,string][] = [
  [/^MODEL_RESOLVER_/, '无法确认模型平台的地址。请核对服务域名，或联系管理员检查网络访问设置。'],
  [/^SLICING_OCR_/, '图片文字识别未完成。请核对原图是否清晰，并确认已启用文字识别服务。'],
  [/^SLICING_(DOC|OFFICE)_/, '文档转换未完成。请确认原件能够正常打开，并检查文档转换服务。'],
  [/^SLICING_/, '资料处理未完成。请先在文档详情查看进度，核对待处理的段落或图片。'],
  [/^DIFY_/, '这个工作流含有不能直接导入的设置。请查看导入预览，调整相应步骤或换用兼容的文件。'],
  [/^RETENTION_/, '暂时无法核对记录的保留状态。请联系管理员检查记录和备份。'],
  [/^NATIVE_/, '插件暂不可用，请到插件市场核对安装进度和可用版本。'],
];
function explain(code?:string){
  if(!code)return;
  if(Object.hasOwn(codes,code))return codes[code];
  return categories.find(([pattern])=>pattern.test(code))?.[1];
}
const formFields:Record<string,string>={
  display_name:'显示名称',confirm_password:'确认密码',provider_name:'平台名称',model_name:'模型名称',model_code:'模型名称',
  max_output_tokens:'回答长度',context_window:'可读取的内容长度',capabilities:'模型能力',temperature:'回答风格',
  max_rounds:'处理轮数',allowed_origins:'允许的服务地址',input_schema:'输入设置',output_schema:'输出设置',
  instructions:'使用说明',system_prompt:'智能体的任务说明',planner_mode:'处理方式',config:'步骤设置',
  key:'字段名',field:'字段名',fields:'字段设置',label:'显示名称',value:'填写的值',type:'类型',method:'请求方式',
  default:'默认值',default_value:'默认值',body:'提交内容',parameters:'参数',status:'状态',version:'版本',
  file_name:'文件名',file_type:'文件类型',document_id:'资料',knowledge_base_id:'知识库',database_id:'数据库',
  table_id:'数据表',table_name:'表名称',query:'查询条件',filter:'筛选条件',rows:'数据行',columns:'数据列',
  workspace_id:'工作空间',owner_id:'所属账号',user_id:'成员',roles:'角色',role_ids:'角色',permissions:'权限',
  spaces:'授权空间',resources:'资源范围',scopes:'权限范围',grant:'授权',reason:'原因',expires_at:'过期时间',
  tool_ids:'工具',connection:'连接',headers:'请求头',auth_type:'认证方式',scope:'范围',path_params:'地址参数',
  max_runtime_seconds:'运行时间上限',reserved_tokens:'每次调用预留量',allowed_file_types:'允许的文件类型',
  content:'内容',message:'消息内容',question:'问题',objective:'任务目标',code:'代码',node_id:'步骤名称',
};
Object.assign(labels,formFields);

function plain(raw:unknown):string {
  if(typeof raw!=='string'||!raw.trim())return '';
  const text=raw.trim();
  if(/^(?:OUTCOME_UNKNOWN|LEASE_LOST|REQUEST_OUTCOME_UNCONFIRMED)\b/.test(text))return uncertain;
  if(/^[A-Z][A-Z_0-9]{1,79}$/.test(text))return explain(text)||'';
  if(/capabilities\.tools/.test(text))return '请在“模型管理”核对工具调用设置，选择支持工具调用的模型。';
  if(/networkerror|failed to fetch|fetch failed|econnrefused/i.test(text))return '暂时连不上服务，请检查网络连接。';
  // Only short, human-readable messages. Support can use the request reference instead.
  if(text.length>480||/traceback|stack trace|exception:|<\/?\w+[ >]|<!doctype|(?:[a-z]:\\|\/(?:root|var|opt|home|usr)\/)|https?:\/\/\S+[\?@]|(?:api[-_ ]?key|cookie|secret|token|password|authorization|密钥|密码|令牌)["']?\s*[:：=]|bearer\s+|sk-[a-z0-9_-]{8,}|[\u0000-\u0008\u000b-\u001f]|[\w-]{40,}/i.test(text))return '';
  if(!/[\u3400-\u9fff]/.test(text))return '';
  if(/\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b|\b[a-z]+(?:_[a-z]+){1,}\b/.test(text))return '';
  return text;
}
const fallback='操作没有完成。请核对填写的内容，仍有问题时请联系管理员。';
const checkWrite='没有收到操作结果。请先核对列表或运行记录，确认是否已完成，避免重复提交。';
const byStatus:Record<number,string>={
  401:codes.AUTH_REQUIRED,403:codes.FORBIDDEN,404:codes.NOT_FOUND,
  408:'等待服务回复超时，请先确认操作是否已完成。',409:codes.CONFLICT,413:codes.PAYLOAD_TOO_LARGE,
  415:'请检查文件或内容的格式，选择页面支持的类型。',422:'有内容不符合要求。请核对必填项和格式。',
  429:'操作过于频繁，请稍后再试。',502:'暂时无法连接业务服务。请稍后重新查看。',
  503:'服务暂时繁忙，请稍后重新查看。',504:'等待服务回复超时，请先确认操作是否已完成。',
};
function describeField(d:any,context:ErrorContext){
  const path=Array.isArray(d.loc)?d.loc:String(d.field||'').replace(/\[(\d+)\]/g,'.$1').split('.');
  const loc=path.filter((item:unknown)=>item!=='body'&&item!=='query'&&item!=='path'||path.length===1);
  const field=loc.at(-1);
  const type=String(d.type||d.code||'');
  if(loc.includes('tools')&&field==='description'){
    const index=context.endpointIndex??Number(loc[loc.indexOf('tools')+1]);
    return '第'+(Number.isInteger(index)&&index>=0?index+1:1)+'个接口的工具说明不能为空';
  }
  const info=d.context||d.ctx||{};
  const limit=(key:string)=>Number.isFinite(info[key])?info[key]:undefined;
  if(field==='password'&&(info.min_length===1||type==='missing'))return '请输入密码';
  if(['password','new_password'].includes(field))return /long/.test(type)?'密码最多允许128位':'密码至少需要8位';
  if(field==='username'&&/short|long/.test(type))return /short/.test(type)?'账号至少需要3位':'账号最多允许64位';
  const parts:Record<string,string>={nodes:'个步骤',inputs:'项输入',fields:'个字段',rows:'行',tools:'个工具',spaces:'个空间',columns:'列'};
  const i=loc.findIndex((part:unknown,at:number)=>at>0&&Number.isInteger(part)&&Number(part)>=0&&Object.hasOwn(parts,loc[at-1]));
  const prefix=i>0?'第'+(loc[i]+1)+parts[loc[i-1]]+'的':'';
  const label=prefix+(typeof field==='string'&&Object.hasOwn(labels,field)?labels[field]:'填写内容');
  if(/missing/.test(type))return '请补充'+label;
  if(/short/.test(type))return label+(limit('min_length')?'至少需要'+limit('min_length')+'个字符':'不能为空');
  if(/long/.test(type))return label+(limit('max_length')?'最多允许'+limit('max_length')+'个字符':'超出长度限制，请缩短');
  for(const [key,word]of [['ge','不能小于'],['le','不能大于'],['gt','要大于'],['lt','要小于']]){
    if(limit(key)!==undefined)return label+word+limit(key);
  }
  if(/int_parsing|int_type|int_from_float/.test(type))return label+'需要填写整数';
  if(/float|number|decimal/.test(type))return label+'需要填写数字';
  if(/date|time/.test(type))return label+'的日期或时间格式不正确';
  if(/extra_forbidden/.test(type))return label+'中有不需要的项目，请按输入要求调整';
  const custom=explain(type)||plain(d.message)||plain(d.msg);
  return custom?label+'：'+custom:label+'不符合要求，请检查格式';
}
const explained=new WeakSet<FormattedError>();
export function formatError(error:unknown,context:ErrorContext={}):FormattedError {
  if(error&&typeof error==='object'&&explained.has(error as FormattedError))return error as FormattedError;
  if(!error)return {message:''};
  if(typeof error==='string')return {message:plain(error)||fallback};
  const e=error as any;
  if(Array.isArray(e.errorFields)){
    const field=e.errorFields[0];
    const issue=plain(field?.errors?.[0]);
    return {message:issue||'请检查标出的必填项和格式。'};
  }
  const value=e.code||e.error?.code;
  const code=typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(value)?value:undefined;
  const ref=e.request_id||e.error?.request_id;
  const request_id=typeof ref==='string'&&ref.length===32&&/^[a-f0-9]{32}$/i.test(ref)?ref:undefined;
  const details=[e.details,e.error?.details,e.detail].find(Array.isArray)||[];
  if(e.message===''&&!code&&!details.length&&!e.status)return {message:''};
  const known=explain(code);
  const raw=e.message||e.error?.message||'';
  const status=typeof e.status==='number'?e.status:0;
  const issues=status>=500||[401,403,404].includes(status)?[]:details
    .filter((d:any)=>d&&typeof d==='object'&&!Array.isArray(d)&&(d.loc||d.field||d.message||d.code))
    .slice(0,20).map((d:any)=>describeField(d,context));
  const messages=[...new Set(issues)].slice(0,3);
  const selected=messages.length?messages.join('。')+(issues.length>3?'。请同时核对其他标出的内容。':''):'';
  let message=selected||known||(status<500&&plain(raw))||byStatus[status]||
    (status>=500?'服务暂时无法完成此操作，请稍后重新查看。':fallback);
  if(e.name==='AbortError')message='操作已取消或登录账号已变化。请先核对当前页面。';
  if(e instanceof TypeError||/fetch failed|failed to fetch|networkerror|econnrefused/i.test(raw))message='暂时无法连接服务，请检查网络连接。';
  if(e.name==='TimeoutError')message=byStatus[408];
  if(e.writeUnconfirmed)message=checkWrite;
  if(known===uncertain)message=uncertain;
  const result={message,...(code?{code}:{}),...(request_id?{request_id}:{})};
  explained.add(result);
  return result;
}
export function errorMessage(error:unknown,context?:ErrorContext){return formatError(error,context).message;}
