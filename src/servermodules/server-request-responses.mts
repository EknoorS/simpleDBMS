import type { Field, Value } from '../simpledbms.mjs';
export type Operator = 'MAX' | 'MIN' | 'SUM' | 'COUNT';

export type traverseRequest = {
  startValue: Value; // or the expected type, e.g., number
  collectionName: string;
  fieldName: string;
  sortOrder: boolean; // or string, depending on the application
};

export type searchRequest = {
  collectionName: string;
  query: string;
};

export type buildHNSWIndexRequest = {
  collectionName: string;
};
export type deleteHNSWIndexRequest = buildHNSWIndexRequest;
export type hasHNSWIndexRequest = { collections: Array<string> };

export type HNSWPossibilityRequest = {
  collections: Array<string>;
};

export type sortRequest = {
  collectionName: string;
  fieldName: string;
  ascending: boolean;
};
export type serverResponse = {
  result: undefined | Array<Array<Field>>;
  succesful: boolean;
  message: string;
};
export type filterRequest = {
  collectionName: string;
  fieldName: string;
  startValue: Value;
  endValue: Value;
};
export type joinRequest = {
  collectionName1: string;
  collectionName2: string;
  fieldNames: [string, string]; // this enforces a length of two (instead of using Array<string> )
  otherFieldNameMap: undefined | Map<string, string>; // undefined when traversing on
};
export type projectRequest = {
  collectionName: string;
  fieldNames: Array<string>;
};
export type groupRequest = {
  colName1: string;
  groupFieldName: string;
  operatorFieldName: string;
  operator: Operator;
};
export type deleteFieldRequest = {
  documentId: string | number;
  collectionName: string;
  fieldName: string;
};
export type addFieldRequest = {
  documentId: string | number;
  collectionName: string;
  fieldName: string;
  fieldValue: Value;
};
export type deleteDocumentRequest = {
  documentId: string | number;
  collectionName: string;
};
export type mutateFieldRequest = {
  documentId: string | number;
  collectionName: string;
  fieldName: string;
  newValue: Value;
};
export type getDocumentRequest = {
  documentId: number | string;
  collectionName: string;
};
export type renameCollectionRequest = {
  oldName: string;
  newName: string;
};

export type loginRequest = {
  username: string;
  password: string;
};

export type createCollectionRequest = {
  fields: Array<Field>;
};
export type startTransactionRequest = {
  collectionNames: Array<string>;
};

export type pageRequest = {
  colName: string;
  startId: Value;
  amount: number;
  inclusive: boolean;
  sortOrder: boolean;
};

export type sortedPageRequest = {
  colName: string;
  fieldName: string;
  startId: Value;
  startValue: Value;
  amount: number;
  inclusive: boolean;
  sortOrder: boolean;
};

export type filteredPageRequest = {
  colName: string;
  fieldName: string;
  startIdPage: Value;
  startValuePage: Value;
  amount: number;
  inclusive: boolean;
  sortOrder: boolean;
  endValue: Value;
  startValue: Value;
};

export type joinPageRequest = {
  collectionName1: string;
  collectionName2: string;
  travFieldName1: string;
  travFieldName2: string;
  startId1: Value;
  startValue1: Value;
  startId2: Value;
  startValue2: Value;
  amount: number;
  inclusive: boolean;
  sortOrder: boolean;
  otherFieldNameMap: Map<string, string>;
};

type response = {
  succesful: boolean;
  message: string;
};
export type renameCollectionResponse = response & { result: string };
export type errorResponse = response & { result: undefined };
export type collectionsNamesResponse = response & { result: string[] };
export type newCollectionResponse = response & { result: string[] };
export type insertResponse = response & { result: Field[] };
export type addFieldResponse = response & { result: Field };
export type deleteFieldResponse = response & { result: undefined };
export type deleteCollectionResponse = response & { result: undefined };
export type deleteDocuementResponse = response & { result: undefined };
export type mutateFieldResponse = response & { result: Field };
export type commitResponse = response & { result: undefined };
export type getDocumentResponse = response & { result: Field[] };
export type traverseStartResponse = response & { result: Field[]; done: boolean };
export type traverseNextResponse = response & { result: Field[] | undefined; done: boolean };
export type collectionResponse = response & { result: Field[][] };
export type pageResponse = response & { result: Field[][] | undefined; lastPage: boolean; emptyCollection: boolean };
export type hasHNSWIndexResponse = response & { result: Array<boolean | undefined> };
export type HNSWPossibilityResponse = {
  possibilities: Array<boolean>;
  message: string;
  succesful: boolean;
};

export type loginResponse = response;

export type cookie = { token: string };
export type auths = { write: boolean; read: boolean; admin: boolean };
export type user = { username: string; passwordHash: string; auths: auths };
export type tokenPayload = { username: string; auths: auths };
export type startTransactionResponse = response & { result?: number };

export type CollectionPermissions = {
  [collectionName: string]: {
    read: boolean;
    write: boolean;
  };
};

export type PermissionsPayload = {
  updatedPermissions: CollectionPermissions;
  standardPermissions: {
    read: boolean;
    write: boolean;
  };
};

export type FlagUpdateBody = {
  flagName: string;
  [key: string]: string;
};
