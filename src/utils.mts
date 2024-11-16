// @author Vladislav Morozov, Ward Van Nuffelen, Ilias Deschuyter
// @date 2024-11-16

declare const __brand: unique symbol;
type Brand<B> = { [__brand]: B };
/**
 * `Brand` is purely imaginary and only exists in the type checker.
 * Branded type lets you use the type you are branding like normal, but prevents you from putting wrong 'flavor' of T into a function.
 * If you know what you are doing you can use `T as BrandedT` or `DifferentlyBrandedT as T as BrandedT`
 * When returning branded type you have to use `as BrandedT`
 */
export type Branded<T, B> = T & Brand<B>;
