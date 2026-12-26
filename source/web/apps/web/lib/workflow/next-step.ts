type StepState = {
  readOnly: boolean;
  nodeDraftDirty: boolean;
  migration: boolean;
  migrationNeedsAdapter: boolean;
  invalid: boolean;
  dirty: boolean;
  saved: boolean;
  newEmptyWorkflow: boolean;
  running: boolean;
  waitingApproval: boolean;
  runFailed: boolean;
  outcomeUnknown: boolean;
  tested: boolean;
  publishedCurrent: boolean;
  canTest: boolean;
  canPublish: boolean;
};

export function nextWorkflowStep(state: StepState) {
  if (state.readOnly) return { action: 'none', title: '只读工作流' } as const;
  if (state.nodeDraftDirty) return { action: 'configure', title: '保存当前节点', detail: '在节点设置顶部点「保存节点」，或点「取消」放弃这次修改。' } as const;
  if (state.migrationNeedsAdapter) return { action: 'configure', title: '处理待适配节点', detail: '先完善标记的节点，再试运行。' } as const;
  if (state.invalid) return { action: 'configure', title: '修正配置', detail: '点「查看节点配置」，按提示补全标记的项目。' } as const;
  if (state.migration && state.dirty) return { action: 'save', title: '保存迁移草稿', detail: '保存后即可完成迁移检查。' } as const;
  if (state.migration) return { action: 'migration', title: '完成迁移检查', detail: '检查通过后即可试运行。' } as const;
  if (state.newEmptyWorkflow) return { action: 'configure', title: '配置开始和输出', detail: '点开始节点，设置需要哪些信息。再点输出节点，设置要返回的内容。' } as const;
  if (!state.saved || state.dirty) return { action: 'save', title: '保存工作流', detail: '保存当前画布和节点配置。' } as const;
  if (state.running) return { action: 'results', title: state.waitingApproval ? '等待审批' : '正在试运行', detail: '可以查看本次进度。' } as const;
  if (state.outcomeUnknown) return { action: 'results', title: '运行结果待核对', detail: '先查看进度或核对运行记录，避免重复提交。' } as const;
  if (state.runFailed) return { action: 'results', title: '试运行未通过', detail: '先查看原因。修改后重新试运行。' } as const;
  if (state.publishedCurrent) return { action: 'workbench', title: '已发布到工作台' } as const;
  if (state.tested && state.canPublish) return { action: 'publish', title: '试运行成功', detail: '点「发布」选择谁可以使用。只想试用时，保留草稿即可。' } as const;
  if (state.tested) return { action: 'results', title: '试运行成功' } as const;
  if (state.canTest) return { action: 'test', title: '试运行当前工作流', detail: '填写本次输入并查看结果。' } as const;
  return { action: 'none', title: '工作流已保存' } as const;
}
