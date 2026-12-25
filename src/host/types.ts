/** A workflow in the form ComfyUI runs. */
export type ApiWorkflow = Record<string, { class_type: string; inputs: Record<string, unknown> }>

/** One node class from ComfyUI's /object_info, as far as this plugin reads it. */
export interface NodeInfo {
  input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> }
  input_order?: { required?: string[]; optional?: string[] }
  output?: unknown[]
  output_node?: boolean
}
export type ObjectInfo = Record<string, NodeInfo>
