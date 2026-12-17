grammar RIVar

entry Program:
    classes+=ClassDecl*;

ClassDecl:
    'class' name=ID
    ('extends' superClass=[ClassDecl:ID])?
    ('(' params+=Param (',' params+=Param)* ')')?
    '{'
        members+=Member*
    '}';

Param:
    name=ID ':' type=[ClassDecl:ID];

Member:
    VarDecl | ConstructiveAssignment;

VarDecl:
    'var' name=ID;

ConstructiveAssignment:
    target=AssignTarget ':=' expr=Expr ';'?;

AssignTarget:
    {infer CrossTarget} obj=ID '.' field=ID |
    {infer LocalTarget} field=ID;

// Expressions — arithmetic only (numbers, refs, calls, parens)

Expr infers ExprNode:
    AddExpr;

AddExpr infers ExprNode:
    MulExpr ({infer BinOp.left=current} op=('+' | '-') right=MulExpr)*;

MulExpr infers ExprNode:
    UnaryExpr ({infer BinOp.left=current} op=('*' | '/') right=UnaryExpr)*;

UnaryExpr infers ExprNode:
    {infer UnaryMinus} '-' operand=Primary |
    Primary;

Primary infers ExprNode:
    {infer NumLit}   value=NUMBER                                      |
    {infer Call}     func=ID '(' (args+=Expr (',' args+=Expr)*)? ')'  |
    {infer CrossRef} obj=ID '.' field=ID                               |
    {infer LocalRef} name=ID                                           |
    '(' inner=Expr ')';

hidden terminal WS: /\s+/;
terminal ID returns string: /[_a-zA-Z]\w*/;
terminal NUMBER returns number: /[0-9]+(\.[0-9]+)?/;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
