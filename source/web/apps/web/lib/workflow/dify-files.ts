import type { MessageEnvelope, ObjectValue, WorkflowDefinition } from './types';

export function difyFileInputs(workflow: WorkflowDefinition) {
  const fields = workflow.interchange?.dify?.local_files;
  const schema = workflow.input_schema;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return [];
  return Object.entries(fields).flatMap(([name, kind]) => {
    if (['__proto__','prototype','constructor'].includes(name)) return [];
    const property = schema?.properties?.[name];
    if (!property || (kind !== 'document' && kind !== 'image')) return [];
    const textOnly = kind === 'document' && workflow.nodes.some(node => node.type === 'document_extractor'
      && node.config.include_plain_text === true && node.inputs?.file_id?.$ref === `inputs.${name}`);
    return [{name, kind, label: property.title || name, required: !!schema?.required?.includes(name), textOnly}];
  });
}

export function difyFileMessage(workflow: WorkflowDefinition, inputs: ObjectValue): MessageEnvelope | undefined {
  const ids = difyFileInputs(workflow).filter(field => field.kind === 'image')
    .flatMap(field => Array.isArray(inputs[field.name]) ? inputs[field.name] : []);
  if (!ids.length) return undefined;
  return {type: 'mixed', text: '运行导入的工作流', attachment_ids: Array.from(new Set(ids))};
}
