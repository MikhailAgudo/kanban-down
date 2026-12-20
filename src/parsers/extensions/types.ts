import { Parent } from 'mdast';

export interface ValueNode extends Parent {
  value: string;
}

export interface DateNode extends ValueNode {
  date: string;
}

export interface TimeNode extends ValueNode {
  time: string;
}
